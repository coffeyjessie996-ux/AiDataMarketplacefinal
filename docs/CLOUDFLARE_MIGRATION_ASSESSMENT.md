# Project EVERYTHING — Cloudflare Migration Assessment

**Status:** Assessment only; no production runtime, database, domain, or deployment settings changed.
**Baseline:** `main` at `0941b7f5c8e7de8091a00fd012cffc0ea2402792`.
**Working branch:** `cloudflare-migration-assessment`.

## Current architecture confirmed from the repository

- Monorepo managed with pnpm workspaces.
- Web application: `apps/web`, Next.js `14.2.15`, React `18.3.1`.
- API: `apps/api`, Express `4.21.2`, TypeScript, Prisma Client `5.22.x`, PostgreSQL.
- The API entry point imports Node modules including `node:crypto`, `bcryptjs`, `jsonwebtoken`, Sentry, Stripe, and Prisma.
- The web app and API are separate Vercel services today; `vercel.json` routes `/api/*` to the API and all other paths to the web app.
- Existing PostgreSQL/Supabase database is intended to remain the source of truth. Do not create a replacement database or run schema migrations as part of the hosting move.

## Recommended migration shape

1. Keep the current production deployment and Supabase project unchanged while testing.
2. Create a separate Cloudflare Workers application from this branch, not from `main`. Use a test-only `workers.dev` URL.
3. Migrate and test the web app first. Cloudflare currently recommends vinext for Next.js on Workers, but vinext is beta; run its compatibility check and full route/build tests before accepting it.
4. Treat the Express/Prisma API as a separate compatibility workstream. Workers can support Node compatibility, but this repository's Prisma 5.22 runtime and generated client must be proven to work with the selected Workers database connection approach before deployment. Evaluate Supabase PostgreSQL through Cloudflare Hyperdrive and a supported Prisma driver adapter; do not assume the current Prisma client can simply be copied into a Worker.
5. Preserve the existing API contract and `/api/*` routing. Test authentication, Stripe webhooks, file/data release gates, blockchain verification, and admin-only routes.
6. Recreate scheduled work only after endpoint authentication, idempotency, and overlap protection are verified. Cloudflare Cron Triggers run in UTC.
7. Switch the production domain only after parity tests, database checks, payment/webhook tests, and rollback planning are complete.

## Existing scheduled endpoints to account for

The current `vercel.json` defines these 11 schedules (UTC):

| Schedule | Endpoint |
|---|---|
| `0 4 * * *` | `/api/cron/security/programs/scout` |
| `0 0 * * *` | `/api/cron/research/federal-awards` |
| `15 0 * * *` | `/api/cron/research/sam-opportunities` |
| `45 0 * * *` | `/api/cron/research/grants-opportunities` |
| `30 0 * * *` | `/api/cron/ai/research-enrichment` |
| `30 1 * * *` | `/api/cron/research/world-bank-opportunities` |
| `15 2 * * *` | `/api/cron/opportunities/scout` |
| `0 3 * * *` | `/api/cron/executive/daily` |
| `0 * * * *` | `/api/cron/sales/qualify-consented-inquiries` |
| `*/5 * * * *` | `/api/cron/agents/work-orders/process` |
| `45 2 * * *` | `/api/cron/buyer-intent/research-prospects` |

Do not enable Cloudflare cron triggers while Vercel schedules are still active unless the job runner has a verified shared lease/idempotency guard. Otherwise tasks may run twice.

## Connection and access checklist

- Install/authorize the Cloudflare Workers & Pages GitHub App for the repository.
- Limit the app to this repository if GitHub offers the choice.
- Connect Cloudflare to this assessment branch and a new test Worker only.
- Do not connect the production custom domain yet.
- Add secrets only in Cloudflare's encrypted Worker secret settings; never commit credentials.
- Required credentials/bindings must be inventoried from the existing deployment configuration before test deployment. Do not paste secrets into chat.
- Keep `main`, Vercel production, and Supabase unchanged until a validated cutover is explicitly ready.

## Exit criteria before production cutover

- Web app builds and passes route-by-route smoke tests on Workers.
- API build and integration tests pass in the actual Workers runtime.
- Prisma can read/write the existing Supabase database through the selected connection path without schema changes.
- Authentication, admin authorization, Stripe signature verification/webhooks, and all payment release gates pass.
- All 11 scheduled jobs have one active scheduler, verified UTC timing, authentication, retry behavior, and duplicate-run protection.
- Observability, backups, rollback, and custom-domain routing are verified.
- A production-like end-to-end test passes before DNS is changed.

## Important current limitation

This document is not a claim that Cloudflare is connected or that an application has been deployed. The GitHub branch is prepared for a safe assessment. Cloudflare account authorization and runtime validation are still required.
