# Netlify migration plan

This repository is a pnpm monorepo with two deployable applications. Deploy them as **two separate Netlify sites** from the same GitHub repository:

- Web site package directory: `apps/web`
- API site package directory: `apps/api`

Keep the base directory at the repository root (`/`) for both sites so pnpm can use the root workspace and lockfile. Use `main` as the production branch. Because the Netlify configuration files are nested, set each site's **Package directory** to its app folder (`apps/web` or `apps/api`). Netlify then discovers that app's nested `netlify.toml`. Leave the Base directory at the repository root. Do not rely on a separate config-file picker in the site-creation wizard. Do not change the existing Vercel production domain or DNS until both Netlify sites have passed the acceptance checks.

## Web site settings

- Repository: `coffeyjessie996-ux/AiDataMarketplacefinal`
- Production branch: `main`
- Base directory: `/`
- Package directory: `apps/web`
- Config file discovered from the Package directory: `apps/web/netlify.toml`
- Build command: `pnpm --filter @ai-data-marketplace/web build`
- Publish directory: `apps/web/.next`
- Environment variable: `API_ORIGIN=https://<API-SITE>.netlify.app`

Netlify should detect the Next.js framework and apply its supported Next.js runtime integration. Confirm the build log shows that integration before treating the site as deployable.

## API site settings

- Repository: `coffeyjessie996-ux/AiDataMarketplacefinal`
- Production branch: `main`
- Base directory: `/`
- Package directory: `apps/api`
- Config file discovered from the Package directory: `apps/api/netlify.toml`
- Build command: `pnpm --filter @ai-data-marketplace/api build`
- Publish directory: `apps/api/public`
- Node.js: `22`

The API site uses a Netlify Functions adapter in `apps/api/netlify/functions/api.mjs`. It sets `VERCEL=1` before importing the existing Express app so that the app does not start its local HTTP listener inside the function. The `/api/*` rewrite forwards requests to that function. The generated Prisma client is included in the function bundle, including its pnpm virtual-store runtime files.

The AI research enrichment route is routed ahead of the catch-all API function to `ai-research-enrichment-background.mjs`. This is necessary because the existing job can process up to ten records sequentially and each AI provider request can take up to 20 seconds. The background function returns HTTP 202 when accepted and continues processing for up to 15 minutes. A successful 202 means the job was queued, not that it finished; check the Agent Activity records for its final result.

Other API endpoints use synchronous functions, whose execution limit is 60 seconds. Any endpoint that can exceed that limit must be moved to a background workflow or redesigned before cutover. Do not assume the migration is complete until all scheduled and long-running routes have been tested.

## Environment variables

Copy the required production environment variables from the existing hosting project into the API site's environment settings using the provider's secure UI. Never commit secrets or paste them into chat.

At minimum, verify the API site's values for:

- `DATABASE_URL` (or the currently supported Supabase/Postgres connection variable)
- `JWT_SECRET` (use the existing production signing secret; do not rotate it during this migration)
- `CRON_SECRET`
- `NODE_ENV=production` (ensures production safeguards are active)
- `VERCEL_ENV=production` (the existing API uses this compatibility flag to enable live Stripe behavior only in production)
- `FRONTEND_URL` (the final web-site origin)
- Stripe keys and webhook signing secret, if Stripe features are enabled
- AI provider keys and all other integrations the production API currently uses

Set the web site's `API_ORIGIN` to the API site's HTTPS origin. Set the API site's `VERCEL_ENV=production` only in its production environment; do not set it for preview or branch deploys, because existing Stripe code uses it to distinguish live and preview payment modes. Set the API site's `FRONTEND_URL` to the web site's HTTPS origin. The API currently allows one configured frontend origin, so do not enable broad wildcard CORS.

## Scheduled jobs

The merged production workflow uses a GitHub Actions repository variable named `API_BASE_URL`, set to the API site's HTTPS origin. It retains `CRON_SECRET` as a GitHub Actions secret. Configure both before relying on scheduled collection; until `API_BASE_URL` and `CRON_SECRET` are present, the workflow deliberately fails fast instead of calling the old Vercel URL. The AI enrichment step uses POST and reports successful enqueueing; check Agent Activity for the background job's completion.

The Vercel cron definitions in `vercel.json` do not run on Netlify. The preparation branch now routes the daily grants, World Bank, general opportunity, buyer-intent, executive, and security-program jobs, plus hourly consented-inquiry qualification, through `.github/workflows/supplier-research-schedule.yml`. USAspending and SAM.gov collectors run three times daily in that workflow, and AI enrichment is queued five times daily through the background function. All scheduled calls use `CRON_SECRET` and `API_BASE_URL`; verify each route's real response and resulting Agent Activity records after the API site is available.

The five-minute `/api/cron/agents/work-orders/process` poll is prepared as a Netlify Scheduled Function (`agent-work-orders-scheduler.mjs`). It first calls a read-only readiness endpoint; idle polls do not start a background invocation. When work or a stale claim is present, it POSTs to `agent-work-orders-background.mjs`, which runs the existing Express worker in Netlify's 15-minute background runtime. The existing `CRON_SECRET` check, one-start-per-UTC-day cap, atomic task claims, retry logic, stale-claim recovery, QA checks, and human-review gate remain in the original worker route. The scheduled poll runs every five minutes in UTC and consumes scheduled-function invocations; monitor Netlify usage after launch. Set `CRON_SECRET` and, preferably, `API_BASE_URL` in the API site's Functions-scoped environment variables. Do not cut over until the scheduler is visible on the published API site and a controlled test proves idle polling, queued dispatch, background completion, retry/recovery, and the human-review gate.

## Acceptance checks before production cutover

1. Both Netlify sites build from `main` with the root pnpm lockfile.
2. API health endpoint responds successfully and reports database configuration correctly.
3. Authentication works using the existing production JWT signing secret.
4. CORS permits the web origin and rejects unrelated origins.
5. A read-only API request can read expected Supabase data.
6. Stripe webhook signature verification works at the new API URL; update the Stripe webhook endpoint only after testing and preserve the old endpoint until cutover is confirmed.
7. Buyer Deal Room payment gating remains locked until Stripe confirms payment.
8. All scheduled research and agent routes are invoked successfully with the existing cron secret.
9. No DNS, custom domain, or existing Vercel production configuration is changed until all checks pass.

## JWT safeguard added on the preparation branch

The migration changes the API to fail at startup in production if `JWT_SECRET` is missing or still equals the public development fallback. Before the first Netlify API deploy, securely copy the existing production JWT secret into the API site's environment. Do not rotate it during migration, or existing user sessions will become invalid. The GitHub build and API tests must pass after this change.
