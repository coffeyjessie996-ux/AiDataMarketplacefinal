import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../../web/app/management/page.tsx', import.meta.url), 'utf8');
const dashboard = readFileSync(new URL('../../web/app/dashboard/page.tsx', import.meta.url), 'utf8');

test('management console is admin-only and uses existing live product and RevOps APIs', () => {
  assert.match(page, /me\.user\?\.role[\s\S]*admin/);
  assert.match(page, /\/dataset-products\/dashboard/);
  assert.match(page, /\/dataset-products\/revops/);
  assert.match(page, /\/users/);
});

test('product management records owner, measurable quality review, and scoped governance evidence', () => {
  assert.match(page, /\/profile/);
  assert.match(page, /\/reviews/);
  assert.match(page, /\/governance-decision/);
  assert.match(page, /freshnessCheckedAt/);
  assert.match(page, /evidenceRefs/);
  assert.match(page, /does not publish or change prices/);
});

test('revenue view distinguishes database paid order gross from cleared revenue', () => {
  assert.match(page, /Database PAID order gross/);
  assert.match(page, /Not settlement-confirmed or cleared revenue/);
  assert.match(page, /processor settlement reconciliation/);
  assert.match(page, /does not create prices, activate billing/);
});

test('admin dashboard links to the management console', () => {
  assert.match(dashboard, /href="\/management"/);
});
