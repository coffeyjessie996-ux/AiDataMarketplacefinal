import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/buyer-prospects.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../web/app/buyer-prospects/page.tsx', import.meta.url), 'utf8');

test('buyer prospect queue is admin-only and stores organization-level research without contact details', () => {
  assert.match(route, /user\.role !== 'admin'/);
  assert.match(route, /source: 'buyer_prospect_research'/);
  assert.doesNotMatch(route, /contactName|email:/);
  assert.match(route, /sourceKey/);
});

test('buyer intent and consent remain separate verification gates', () => {
  assert.match(route, /buyerIntentStatus: input\.buyerIntentEvidenceUrl \? 'EVIDENCE_REVIEW_REQUIRED' : 'NOT_VERIFIED'/);
  assert.match(route, /consentStatus: 'NOT_GRANTED'/);
  assert.match(route, /notes\.externalContactAllowed = notes\.buyerIntentStatus === 'VERIFIED' && notes\.consentStatus === 'VERIFIED'/);
  assert.match(route, /buyerIntentVerified/);
  assert.match(route, /consentVerified/);
});

test('prospect research does not create outreach, work orders, or revenue', () => {
  assert.match(route, /No contact, outreach, work order, proposal submission, or revenue is created/);
  assert.doesNotMatch(route, /sendMail|createCheckoutSession|agentWorkOrder\.create/);
});

test('buyer prospect page displays official partner channels and requires source evidence', () => {
  assert.match(page, /providers\.datarade\.ai\/apply/);
  assert.match(page, /micro1\.ai\/company-referral/);
  assert.match(page, /joinhandshake\.com\/ai\/data-partnerships\/referral/);
  assert.match(page, /Primary public evidence URL/);
  assert.match(page, /Save research prospect/);
});
