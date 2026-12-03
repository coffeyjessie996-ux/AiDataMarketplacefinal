import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/labeling.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../web/app/labeling/page.tsx', import.meta.url), 'utf8');

test('labeling requests require provenance and no-sensitive-data confirmations', () => {
  assert.match(route, /rightsConfirmed: z\.literal\(true\)/);
  assert.match(route, /noSensitiveDataConfirmed: z\.literal\(true\)/);
  assert.match(page, /personal email archives/);
});

test('quote acceptance does not trigger payment and only customers can access own jobs', () => {
  assert.match(route, /where: \{ id: req\.params\.id, customerId: user\.id \}/);
  assert.match(route, /does not initiate payment/);
  assert.doesNotMatch(route, /stripe|checkout|paymentIntents/i);
});

test('admin workflow requires accepted quote before work starts and QA before completion', () => {
  assert.match(route, /job\.status !== 'ACCEPTED'/);
  assert.match(route, /QUALITY_REVIEW/);
  assert.match(route, /QUALITY_REVIEW: \['COMPLETED', 'IN_PROGRESS'\]/);
  assert.match(route, /IN_PROGRESS: \['QUALITY_REVIEW'\]/);
});
