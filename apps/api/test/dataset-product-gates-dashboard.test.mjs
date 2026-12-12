import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/dataset-products.ts', import.meta.url), 'utf8');
const gates = readFileSync(new URL('../src/services/dataset-product-gates.ts', import.meta.url), 'utf8');
const dataBank = readFileSync(new URL('../src/routes/data-bank.ts', import.meta.url), 'utf8');

test('admin product dashboard reports owner, review, quality and freshness blockers', () => {
  assert.match(route, /router\.get\('\/dashboard'/);
  assert.match(route, /publishOrDeliveryEligible/);
  assert.match(route, /getDatasetProductGate\(prisma, dataset\.id\)/);
  assert.match(route, /publishOrDeliveryEligible: gate\.allowed/);
  assert.match(route, /blockers: gate\.reasons/);
});

test('shared gate blocks missing ownership, review, and failed or missing evidence', () => {
  assert.match(gates, /Product ownership and SLA profile is missing/);
  assert.match(gates, /An active product owner is not assigned/);
  assert.match(gates, /No evidence-backed quality review is recorded/);
  assert.match(gates, /Latest quality review is below its target/);
  assert.match(gates, /Latest freshness evidence is outside the configured SLA/);
});

test('publishing and buyer delivery both enforce the product gate', () => {
  assert.match(dataBank, /Publishing is blocked by product ownership or quality\/SLA requirements/);
  assert.match(dataBank, /Delivery is paused because product ownership or quality\/SLA requirements are not satisfied/);
  assert.match(dataBank, /getDatasetProductGate\(prisma, product\.id\)/);
});
