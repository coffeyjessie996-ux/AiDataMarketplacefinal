# Companion Factory: isolated local testing

This setup gives the API its own local PostgreSQL database. It does not use the hosted Supabase production database, copy production data, deploy to Vercel, or run live payments.

## Requirements

- Node.js 20 or later
- pnpm (use the version already selected by the repository, if present)
- Docker Desktop or Docker Engine with the Compose plugin

## 1. Start the local database

From the repository root:

```bash
docker compose -f docker-compose.local.yml up -d db
docker compose -f docker-compose.local.yml ps
```

PostgreSQL is bound to 127.0.0.1:54329 and stored in a dedicated Docker volume. The init script creates local no-login `anon` and `authenticated` roles required by existing Supabase-hardening migrations.

## 2. Configure the API

```bash
cp apps/api/.env.local.example apps/api/.env
```

Keep the local `DATABASE_URL` exactly as shown unless you deliberately change the Compose port, database name, or local password. Replace the development JWT secret with a random local-only value.

Do not put production Supabase credentials, a Supabase service-role key, or a live Stripe key in this file. For checkout testing, use a Stripe TEST-mode key only. If no test key is available, skip payment-provider calls and test the non-payment UI/API paths.

## 3. Install dependencies and apply migrations

```bash
pnpm install
pnpm --filter @ai-data-marketplace/api prisma:generate
pnpm --filter @ai-data-marketplace/api prisma:migrate:deploy
```

This applies the checked-in Prisma migrations to the local database only. Do not run `prisma migrate reset` against any hosted database.

## 4. Run the app locally

In one terminal:

```bash
pnpm --filter @ai-data-marketplace/api dev
```

In another terminal:

```bash
pnpm --filter @ai-data-marketplace/web dev
```

Open http://localhost:3000. The API listens on http://localhost:4000. Check http://localhost:4000/health for its health response.

## 5. Verify isolation

Before testing, confirm the API environment points to:

`localhost:54329/companion_factory_dev`

Never point this local setup at the production Supabase hostname. No production records are imported. Do not run live checkout, payout, outbound email, or family-location actions in local tests.

## 6. Stop and reset local resources

Stop the local database while preserving its local data:

```bash
docker compose -f docker-compose.local.yml down
```

Delete the local database volume and all local test records (destructive, local only):

```bash
docker compose -f docker-compose.local.yml down -v
```

The Docker volume is named `companion_factory_local_pgdata`. This setup is intended for development and is not a production deployment.
