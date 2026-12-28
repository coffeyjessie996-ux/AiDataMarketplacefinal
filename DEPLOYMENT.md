# AI Data Marketplace — deployment

## 1. Supabase

Keep the existing Supabase PostgreSQL project and database. Set the Netlify runtime environment variable `DATABASE_URL` to the existing production connection string. Do not commit database credentials.

For production API access, also configure:

- `JWT_SECRET` — the existing production signing secret; do not rotate it during migration unless a coordinated token invalidation is intended.
- `NODE_ENV=production`
- `FRONTEND_URL` — the Netlify production site origin (for example, `https://<your-site>.netlify.app`).
- `CRON_SECRET` — the existing shared secret used by scheduled agent work-order functions.
- Any existing integration secrets required by enabled features (for example, Stripe, Gmail, Agent Exchange, and research providers). Add them as Netlify runtime variables, never in this repository.

Do not enable live Stripe checkout or payouts until the real payment and payout paths have been verified end to end. The repository currently documents payout functions as simulated.

## 2. Netlify (single site, repository root)

Connect the GitHub repository `coffeyjessie996-ux/AiDataMarketplacefinal` to one Netlify site. Use `main` as the production branch. Keep the Base directory at the repository root (leave it blank in Netlify's UI). The root `netlify.toml` builds the API and Next.js web app together, publishes the Next.js output, and registers the API/background functions.

The repository uses pnpm workspaces. Netlify should install dependencies from the root `pnpm-lock.yaml`. Node.js 22 is configured in `netlify.toml`.

The API is served through Netlify Functions at `/api/*`. The two long-running background jobs have dedicated function routes. The work-order scheduler function runs every five minutes and requires `CRON_SECRET` plus the Netlify site URL (available as `URL` at runtime).

Do not deploy a Deploy Preview as production. Validate the production deploy on the `main` branch only after the site has been configured and required environment variables are present.

## 3. Database migrations

From the repository root after installing dependencies:

```bash
pnpm --filter @ai-data-marketplace/api exec prisma migrate deploy --schema=prisma/schema.prisma
```

Run production migrations only after reviewing the pending migration list and confirming the target Supabase project. Do not run `migrate dev` against production.

## 4. Production checks

After the first production deployment:

- Confirm `/api/health` reports `ok: true` and `databaseConfigured: true`.
- Confirm login and authenticated API requests work.
- Confirm the scheduled function can authenticate using `CRON_SECRET`.
- Confirm the Next.js pages and static assets load.
- Verify Stripe webhook signatures and payment settlement independently before enabling live checkout or delivery release.

Authentication uses bcrypt password hashing and signed JWTs. Password hashes are not returned by API responses. The scraper uses standard `fetch` and does not require a browser runtime.
