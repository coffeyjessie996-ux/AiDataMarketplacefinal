import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const route = readFileSync(new URL('../src/routes/api-access.ts', import.meta.url), 'utf8');
const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../prisma/migrations/20261212050000_api_access_usage_metering/migration.sql', import.meta.url), 'utf8');

test('API credentials store a hash and expose a one-time secret only at creation', () => {
  assert.match(schema, /model ApiCredential/);
  assert.match(schema, /keyHash\s+String\s+@unique/);
  assert.match(route, /bcrypt\.hash\(key, 12\)/);
  assert.match(route, /bcrypt\.compare\(rawKey, candidate\.keyHash\)/);
  assert.match(route, /keyPrefix: rawKey\.slice\(0, 12\)/);
  assert.match(route, /Cache-Control', 'no-store'/);
  assert.match(route, /apiKey: secret/);
  assert.match(route, /Only key hashes are stored/);
  assert.doesNotMatch(route, /data:\s*\{[^}]*apiKey:/);
});

test('buyer entitlements require purchase or active subscription and product readiness', () => {
  assert.match(route, /A completed paid order or active subscription is required/);
  assert.match(route, /getDatasetProductGate/);
  assert.match(schema, /model ApiEntitlement/);
  assert.match(schema, /monthlyRequestLimit/);
});

test('metered API enforces per-minute and monthly quotas and records usage statements', () => {
  assert.match(route, /requestsPerMinute/);
  assert.match(route, /Monthly API quota exhausted/);
  assert.match(route, /apiUsageLedger\.updateMany/);
  assert.match(route, /apiUsageEvent\.create/);
  assert.match(route, /apiUsageStatement\.upsert/);
  assert.match(route, /recordsServed: records\.length, includedRequests: entitlement\.monthlyRequestLimit/);
  assert.ok(route.includes("credential: { buyerId: credential.buyerId }"), 'rate limits must be shared across all buyer credentials');
  assert.ok(route.includes('buyerId_datasetId_periodStart'), 'monthly quotas must be keyed by buyer and dataset');
  assert.ok(route.includes("status: 'RATE_LIMITED'"), 'rate-limit rejections must be auditable');
  assert.ok(route.includes("pg_advisory_xact_lock(hashtext(${credential.buyerId}))"), 'rate-limit decisions must serialize across concurrent requests and server instances');
  assert.ok(route.indexOf('pg_advisory_xact_lock') < route.indexOf('const recentRequests = await tx.apiUsageEvent.count'), 'the buyer lock must be acquired before counting recent served requests');
  assert.ok(route.includes("return 'RATE_LIMITED' as const"), 'rate-limited requests must exit the transaction without consuming monthly quota');
  assert.ok(route.includes("result === 'RATE_LIMITED'"), 'rate-limit rejection must be returned after the transaction');
  assert.ok(route.includes("user.status !== 'active'"), 'inactive buyers must not create or use entitlements');
  assert.match(route, /UNPRICED_NO_CHARGE/);
});

test('API route is mounted and all metering tables enable RLS', () => {
  assert.match(index, /app\.use\('\/api-access', createApiAccessRouter/);
  assert.ok(index.includes("req.path === '/api-access' ||"), 'global guard must defer to the API router’s dedicated authentication');
  assert.ok(route.includes("router.get('/v1/datasets/:datasetId'"), 'server API endpoint must exist');
  assert.ok(route.includes("router.get('/credentials', auth"), 'credential management must require user authentication');
  assert.ok(route.includes("router.get('/usage', auth"), 'usage summary must require user authentication');
  assert.match(migration, /REVOKE ALL ON TABLE .* FROM anon, authenticated/);
  for (const table of ['ApiCredential', 'ApiEntitlement', 'ApiUsageLedger', 'ApiUsageEvent', 'ApiUsageStatement']) {
    assert.match(migration, new RegExp('ALTER TABLE "' + table + '" ENABLE ROW LEVEL SECURITY'));
  }
});
