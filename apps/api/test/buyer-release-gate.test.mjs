import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const dealControl = readFileSync(new URL('../src/routes/deal-control.ts', import.meta.url), 'utf8');
const apiAccess = readFileSync(new URL('../src/routes/api-access.ts', import.meta.url), 'utf8');
const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
const releaseGate = readFileSync(new URL('../src/services/buyer-release-gate.ts', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../prisma/migrations/20261221090000_link_orders_to_deal_control/migration.sql', import.meta.url), 'utf8');

test('Deal Control can be linked one-to-one to an order without changing legacy orders', () => {
  assert.match(schema, /dealControlRecord\\s+DealControlRecord\\?/);
  assert.match(schema, /orderId\\s+String\\?\\s+@unique/);
  assert.match(schema, /order\\s+Order\\?\\s+@relation\\(fields: \\[orderId\\]/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS "orderId" TEXT/);
  assert.match(migration, /REFERENCES public\\."Order"\\("id"\\)/);
});

test('the five buyer release checks are explicit and evidence-backed', () => {
  for (const key of ['IDENTIFIED_PAYER', 'SIGNED_SCOPE', 'AGREED_FEE', 'ACCEPTANCE_CRITERIA', 'PAYMENT_STATUS']) {
    assert.ok(dealControl.includes("'" + key + "'"));
    assert.ok(releaseGate.includes("'" + key + "'"));
  }
  assert.match(dealControl, /A Pass requires a meaningful note and an evidence reference/);
  assert.match(dealControl, /releaseDeal\\.order\\.status !== 'PAID'/);
  assert.match(dealControl, /contractValueCents !== releaseDeal\\.order\\.totalCents/);
});

test('authorization and both delivery channels enforce the same five-point gate', () => {
  assert.match(dealControl, /PRE_DELIVERY_GATES\\.filter/);
  assert.match(dealControl, /PAYMENT_NOT_CONFIRMED/);
  assert.match(releaseGate, /DELIVERY_NOT_AUTHORIZED/);
  assert.match(index, /getOrderBuyerReleaseGate\\(prisma, order\\.id\\)/);
  assert.match(apiAccess, /getDatasetBuyerReleaseGate/);
  assert.match(releaseGate, /dealControlRecord: \\{ isNot: null \\}/);
});
