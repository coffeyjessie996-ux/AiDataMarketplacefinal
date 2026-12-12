import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const route = readFileSync(new URL('../src/routes/billing-catalog.ts', import.meta.url), 'utf8');
const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../prisma/migrations/20261212060000_billing_catalog_drafts/migration.sql', import.meta.url), 'utf8');

test('subscription plans and usage rate cards are draft-only with nullable prices', () => {
  assert.match(schema, /model BillingPlanCatalog/);
  assert.match(schema, /model UsageRateCard/);
  assert.match(schema, /amountCents\s+Int\?/);
  assert.match(schema, /pricePerBlockCents\s+Int\?/);
  assert.match(route, /status: 'DRAFT'/);
  assert.match(route, /approvalRequired: true/);
  assert.match(route, /stripeProductId: null/);
  assert.match(route, /stripePriceId: null/);
  assert.match(route, /billingProvider: 'METRONOME_PENDING'/);
  assert.match(route, /activationEnabled: false/);
});

test('billing catalog is administrator-only and cannot create external billing objects', () => {
  assert.match(route, /req\.user\.role !== 'admin'/);
  assert.match(route, /router\.get\('\/available', auth/);
  assert.match(route, /status: 'ACTIVE', approvalRequired: false/);
  assert.match(route, /checkoutEnabled: false/);
  assert.match(route, /router\.post\('\/plans'/);
  assert.match(route, /router\.post\('\/usage-rates'/);
  assert.doesNotMatch(route, /stripe\.products\.create|stripe\.prices\.create|checkout\.sessions\.create|invoices\.create/);
  assert.match(route, /METRONOME_PENDING/);
  assert.doesNotMatch(route, /fetch\(|axios\.|stripe\./i);
  assert.match(index, /app\.use\('\/billing-catalog', createBillingCatalogRouter/);
  assert.match(index, /req\.path === '\/billing-catalog\/available'/);
  for (const table of ['BillingPlanCatalog', 'UsageRateCard', 'BillingCatalogEvent']) {
    assert.match(migration, new RegExp('ALTER TABLE "' + table + '" ENABLE ROW LEVEL SECURITY'));
  }
  assert.match(migration, /REVOKE ALL ON TABLE .* FROM anon, authenticated/);
});
