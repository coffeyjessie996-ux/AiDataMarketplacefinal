import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/agents.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../web/app/broker/page.tsx', import.meta.url), 'utf8');

test('Project EVERYTHING creates private buyer demand unless the buyer explicitly opts in', () => {
  assert.match(route, /status: optedIn \? 'BROKER_REQUEST_OPEN' : 'BROKER_REQUEST_PRIVATE'/);
  assert.match(route, /contactConsentAt: optedIn \? new Date\(\) : null/);
  assert.match(route, /buyerEmail: user\.email/);
});

test('supplier offers require authority, rights, and introduction consent', () => {
  assert.match(route, /body\.ownerAuthorized !== true \|\| body\.rightsConfirmed !== true \|\| body\.allowIntroductions !== true/);
  assert.match(route, /BROKER_OFFER_ATTESTATION/);
  assert.match(route, /BROKER_INTRODUCTION_REQUESTED/);
  assert.match(route, /PENDING_HUMAN_REVIEW/);
  assert.match(route, /meta\.ownerAuthorized !== true \|\| meta\.rightsConfirmed !== true \|\| !meta\.introConsentAt/);
});

test('broker board never returns buyer email and does not initiate external actions', () => {
  assert.match(route, /select: \{ id: true, query: true, category: true, companyName: true, interest: true, message: true, status: true, buyerEmail: true, createdAt: true \}/);
  assert.match(route, /Contact details remain private/);
  assert.doesNotMatch(route, /sendMail|sendEmail|stripe\.checkout|paymentIntents|GenUI\.openUrl/i);
});

test('reverse marketplace UI provides buyer demand and supplier offer forms with consent gates', () => {
  assert.match(page, /Post a need\. Find the supply\./);
  assert.match(page, /I need something/);
  assert.match(page, /I can supply something/);
  assert.match(page, /allowIntroductions/);
  assert.match(page, /ownerAuthorized/);
});
