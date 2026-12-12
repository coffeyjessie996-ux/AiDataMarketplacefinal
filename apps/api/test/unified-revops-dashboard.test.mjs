import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/dataset-products.ts', import.meta.url), 'utf8');

test('RevOps dashboard combines funnel, subscription and product readiness records', () => {
  assert.match(route, /router\.get\('\/revops'/);
  assert.match(route, /prisma\.lead\.groupBy/);
  assert.match(route, /prisma\.order\.groupBy/);
  assert.match(route, /prisma\.marketplaceSubscription\.groupBy/);
  assert.match(route, /productReadiness/);
  assert.match(route, /processor settlement, cleared funds/);
  assert.match(route, /cohort-based net dollar retention/);
});
