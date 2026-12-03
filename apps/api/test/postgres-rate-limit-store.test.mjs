import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const cron = readFileSync(new URL('../src/routes/cron.ts', import.meta.url), 'utf8');
const store = readFileSync(new URL('../src/lib/postgres-rate-limit-store.ts', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../prisma/migrations/20261203170000_api_rate_limit_buckets/migration.sql', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');

test('cron endpoints use standard Express rate-limit middleware', () => {
  assert.match(cron, /import \{ rateLimit \} from 'express-rate-limit'/);
  assert.match(cron, /router\.get\('\/research\/sam-opportunities', samOpportunityRateLimit,/);
  assert.match(cron, /router\.get\('\/opportunities\/scout', opportunityScoutRateLimit,/);
  assert.match(cron, /windowMs: 15 \* 60 \* 1000/);
  assert.match(cron, /limit: 3/);
  assert.doesNotMatch(cron, /cronRequestWindows|allowCronRequest/);
});

test('rate-limit counters are shared and increment atomically in PostgreSQL', () => {
  assert.match(store, /implements Store/);
  assert.match(store, /readonly localKeys = false/);
  assert.match(store, /ON CONFLICT \("key"\) DO UPDATE SET/);
  assert.match(store, /"hits" = CASE WHEN "ApiRateLimitBucket"/);
  assert.match(store, /createHash\('sha256'\)/);
  assert.match(store, /\$queryRawUnsafe<RateLimitRow\[]>\(query, this\.hashKey\(key\), this\.windowMs\)/);
  assert.match(store, /\$executeRawUnsafe/);
});

test('rate-limit persistence is additive and not exposed through Supabase Data API roles', () => {
  assert.match(schema, /model ApiRateLimitBucket/);
  assert.match(schema, /@@index\(\[resetAt\]\)/);
  assert.match(migration, /CREATE TABLE "ApiRateLimitBucket"/);
  assert.match(migration, /ApiRateLimitBucket_resetAt_idx/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
});

test('Express uses the trusted Vercel proxy hop to resolve client IPs', () => {
  assert.match(app, /app\.set\('trust proxy', 1\)/);
});
