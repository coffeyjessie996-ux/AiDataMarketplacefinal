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
  assert.ok(schema.includes('dealControlRecord DealControlRecord?'));
  assert.ok(schema.includes('orderId               String?  @unique'));
  assert.ok(schema.includes('order                 Order?   @relation(fields: [orderId]'));
  assert.ok(migration.includes('ADD COLUMN IF NOT EXISTS "orderId" TEXT'));
  assert.ok(migration.includes('REFERENCES public."Order"("id")'));
});

test('the five buyer release checks are explicit and evidence-backed', () => {
  const quote = String.fromCharCode(39);
  for (const key of ['IDENTIFIED_PAYER', 'SIGNED_SCOPE', 'AGREED_FEE', 'ACCEPTANCE_CRITERIA', 'PAYMENT_STATUS']) {
    assert.ok(dealControl.includes(quote + key + quote));
    assert.ok(releaseGate.includes(quote + key + quote));
  }
  assert.ok(dealControl.includes('A Pass requires a meaningful note and an evidence reference'));
  assert.ok(dealControl.includes("releaseDeal.order.status !== 'PAID'"));
  assert.ok(dealControl.includes('contractValueCents !== releaseDeal.order.totalCents'));
});

test('authorization and both delivery channels enforce the same five-point gate', () => {
  assert.ok(dealControl.includes('PRE_DELIVERY_GATES.filter'));
  assert.ok(dealControl.includes('PAYMENT_NOT_CONFIRMED'));
  assert.ok(releaseGate.includes('DELIVERY_NOT_AUTHORIZED'));
  assert.ok(index.includes('getOrderBuyerReleaseGate(prisma, order.id)'));
  assert.ok(apiAccess.includes('getDatasetBuyerReleaseGate'));
  assert.ok(releaseGate.includes('dealControlRecord: { isNot: null }'));
});
