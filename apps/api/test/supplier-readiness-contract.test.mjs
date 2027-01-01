import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/supplier-readiness.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../web/app/agents/supplier-readiness/page.tsx', import.meta.url), 'utf8');

test('supplier readiness API is restricted to authenticated administrators', () => {
  assert.match(route, /router\.use\(auth/);
  assert.match(route, /user\.role !== 'admin'/);
  assert.match(route, /Admin access required/);
});

test('all five qualification gates start unverified and positive decisions require a named source', () => {
  assert.match(route, /'BUSINESS_VERIFICATION'[\s\S]*'PRODUCTION_VERIFICATION'[\s\S]*'QUALITY_VERIFICATION'[\s\S]*'LOGISTICS_VERIFICATION'[\s\S]*'BUYER_QUALIFICATION'/);
  assert.match(route, /gateIds\.reduce[\s\S]*'NOT_VERIFIED'/);
  assert.match(route, /value\.status === 'PASS' \|\| value\.status === 'CONDITIONAL'/);
  assert.match(route, /value\.sourceName\.length < 2/);
});

test('evidence links are HTTPS-only and evidence history is append-only', () => {
  assert.match(route, /Evidence links must be valid HTTPS URLs/);
  assert.match(route, /new URL\(value\)/);
  assert.match(route, /eventType: 'EVIDENCE_ADDED'/);
  assert.match(route, /eventType: 'GATE_REVIEWED'/);
  assert.match(page, /Audit history/);
});

test('buyer match remains a review lead and cannot trigger commercial actions', () => {
  assert.match(route, /qualificationStatus: 'REVIEW_REQUIRED'/);
  assert.match(route, /Capacity arithmetic is indicative only/);
  assert.doesNotMatch(route, /sendEmail|sendMail|stripe|checkout|paymentIntents/i);
  assert.match(page, /research lead—not a purchase order or verified commitment/);
});
