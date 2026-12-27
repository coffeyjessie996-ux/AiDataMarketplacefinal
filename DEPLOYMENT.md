# AI Data Marketplace — deployment

## 1. Supabase
Create/use the Supabase PostgreSQL database for this project. Set the API service environment variable `DATABASE_URL` to the Supabase connection string. Do not commit the database password.

Expected shape:

`postgresql://postgres:<DATABASE_PASSWORD>@db.iyilhiotnbgyhexvbnbj.supabase.co:5432/postgres?sslmode=require`

## 2. Vercel
This repository is configured for Vercel Services: one Next.js web service and one Express API service. Vercel routes `/api/*` to the API and everything else to the web service.

Set these environment variables for the API service:

- `DATABASE_URL` — Supabase PostgreSQL connection string
- `JWT_SECRET` — long random secret
- `NODE_ENV=production`
- `FRONTEND_URL` — the deployed web origin if CORS is needed outside the same-domain route
- `STRIPE_SECRET_KEY` — only when real Stripe payouts are enabled

The web service can use the default `NEXT_PUBLIC_API_URL=/api`.

## 3. Database
From the repository root after installing dependencies:

```bash
npm run prisma:generate --workspace @ai-data-marketplace/api
npx prisma migrate deploy --schema=apps/api/prisma/schema.prisma
npm run prisma:seed --workspace @ai-data-marketplace/api
```

Use `migrate deploy`, not `migrate dev`, for production.

## 4. Production notes
- Authentication now uses bcrypt password hashing and signed JWTs.
- Password hashes are not returned by API responses.
- The old localhost/demo authentication fallback was removed.
- The scraper uses standard `fetch` so the API does not require a browser runtime.
- Stripe payout functions are still simulated; connect a real payout flow before accepting real money.
- Replace the seeded demo credentials before production use.

## 5. Cloudflare Workers frontend
The Next.js frontend is configured for Cloudflare Workers using the OpenNext adapter. The Express/Prisma API remains a separate service; Workers does not run this API as-is.

1. In Cloudflare, create a Worker and connect the GitHub repository `coffeyjessie996-ux/AiDataMarketplacefinal`.
2. Set the repository root as the build root and install command to `pnpm install --frozen-lockfile`.
3. Configure the separate Workers Builds commands:
   - Build command: `pnpm --filter @ai-data-marketplace/web build:cloudflare`
   - Deploy command: `pnpm --filter @ai-data-marketplace/web deploy:cloudflare`
   The build command generates the Next.js app and OpenNext Worker bundle; the deploy command publishes that bundle. Set the Worker name to `ai-data-marketplace-web` to match `apps/web/wrangler.jsonc`.
4. The frontend defaults `NEXT_PUBLIC_API_URL` to `https://aidatamarketplacefinal.vercel.app/api`. Override it as a build environment variable if the API is hosted at a different public URL. This value is embedded in the frontend bundle.
5. On the API host, set `FRONTEND_URL` to the Cloudflare Worker URL so the API permits browser requests from the frontend.
6. Add any other required frontend environment variables in the Cloudflare Worker settings before deployment. Keep secrets in Cloudflare's secret settings, not in this repository.

The Cloudflare build command skips the Next.js build-time lint step; run `pnpm --filter @ai-data-marketplace/web lint` separately.

For local production-preview testing, run `pnpm --filter @ai-data-marketplace/web preview:cloudflare` from the repository root.
