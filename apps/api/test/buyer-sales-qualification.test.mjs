import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const pipelineSource = readFileSync(new URL('../src/routes/pipeline.ts', import.meta.url), 'utf8');
const uiSource = readFileSync(new URL('../../web/app/pipeline/page.tsx', import.meta.url), 'utf8');

function sectionBetween(source, start, end) {
  const startAt = source.indexOf(start);
  assert.notEqual(startAt, -1, `Expected source marker: ${start}`);
  const endAt = source.indexOf(end, startAt);
  assert.notEqual(endAt, -1, `Expected end marker: ${end}`);
  return source.slice(startAt, endAt);
}

test('buyer contact queue is administrator-only and consent-gated', () => {
  const route = sectionBetween(pipelineSource, "router.get('/buyer-demand'", "router.post('/buyer-demand/:id/convert'");
  assert.match(route, /user\.role !== 'admin'/);
  assert.match(route, /contactConsentAt: \{ not: null \}/);
  assert.match(route, /buyerEmail: \{ not: null \}/);
  assert.match(route, /anonymousSearches/);
});

test('buyer inquiry conversion requires explicit permission and valid email', () => {
  const route = sectionBetween(pipelineSource, "router.post('/buyer-demand/:id/convert'", "router.get('/leads'");
  assert.match(route, /user\.role !== 'admin'/);
  assert.match(route, /!inquiry\.contactConsentAt/);
  assert.match(route, /score\.contactPermitted/);
  assert.match(route, /buyer-inquiry:/);
  assert.match(route, /No message was sent/);
});

test('buyer scoring is evidence-based and capped without consent', () => {
  const scorer = sectionBetween(pipelineSource, 'function scoreBuyerInquiry', 'function calculateLeadPriority');
  assert.match(scorer, /Explicit contact permission recorded/);
  assert.match(scorer, /Valid buyer email supplied/);
  assert.match(scorer, /Budget range indicated/);
  assert.match(scorer, /Math\.min\(score, 49\)/);
  assert.match(scorer, /not a probability of purchase or revenue forecast/i);
});

test('buyer inquiry imports remain separate from supplier research and public job opportunities', () => {
  assert.match(pipelineSource, /source: 'buyer_inquiry'/);
  assert.match(pipelineSource, /sourceRecordId: inquiry\.id/);
  assert.match(uiSource, /Buyer qualification &amp; deal closers/);
  assert.match(uiSource, /AI SALES DIVISION/);
  assert.match(uiSource, /No automatic outreach, stage changes, discounts, offers, or payments/);
});

test('existing sales stages and human-reviewed deal closer remain in place', () => {
  assert.match(pipelineSource, /const stages = \['NEW', 'QUALIFIED', 'CONTACTED', 'PROPOSAL', 'WON', 'LOST'\]/);
  assert.match(pipelineSource, /PLAN_ONLY_NOT_SENT/);
  assert.match(uiSource, /Build close plan/);
});
