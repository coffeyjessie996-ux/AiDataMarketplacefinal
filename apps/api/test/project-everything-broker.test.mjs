import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/agents.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../web/app/broker/page.tsx', import.meta.url), 'utf8');
const adminPage = readFileSync(new URL('../../web/app/deal-control/page.tsx', import.meta.url), 'utf8');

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

test('deal control center is administrator-only and checks consent before approval', () => {
  assert.match(route, /if \(user\.role !== 'admin'\) return res\.status\(403\)/);
  assert.match(route, /router\.get\('\/broker\/admin\/deals', requireBrokerAdmin/);
  assert.match(route, /router\.patch\('\/broker\/admin\/deals\/:activityId', requireBrokerAdmin/);
  assert.match(route, /buyerRequest\.status !== 'BROKER_REQUEST_OPEN' \|\| !buyerRequest\.contactConsentAt/);
  assert.match(route, /supplierMeta\.ownerAuthorized !== true \|\| supplierMeta\.rightsConfirmed !== true \|\| !supplierMeta\.introConsentAt/);
  assert.match(route, /contactShareConsentAt/);
  assert.match(route, /buyerContactSharingAllowed/);
  assert.match(route, /supplierContactSharingAllowed/);
  assert.match(route, /APPROVED_FOR_MANUAL_INTRODUCTION/);
  assert.match(route, /No message was sent and no contact details were shared/);
});

test('deal control center UI does not expose contact fields or claim revenue', () => {
  assert.match(adminPage, /Deal Control Center/);
  assert.match(adminPage, /Approve for manual introduction/);
  assert.match(adminPage, /Decline/);
  assert.match(adminPage, /Contacts remain private/);
  assert.match(adminPage, /mutual consent recorded/);
  assert.match(adminPage, /Only cleared receipts belong in actual revenue reporting/);
  assert.doesNotMatch(adminPage, /buyerEmail|supplierEmail|send_message|sendEmail/i);
});

test('approved broker introductions support staged deal tracking without booking forecast as revenue', () => {
  assert.match(route, /router\.patch\('\/broker\/admin\/deals\/:activityId\/stage', requireBrokerAdmin/);
  assert.match(route, /Only approved introductions can enter deal tracking/);
  assert.match(route, /estimatedCommissionCents/);
  assert.match(route, /Forecast commission is not actual revenue/);
  assert.match(adminPage, /Deal stage, evidence & commission forecast/);
  assert.match(adminPage, /Save deal stage & forecast/);
  assert.match(adminPage, /actual revenue/);
});


test('deal milestones require evidence notes and enforce contracted-to-fulfilled-to-won progression', () => {
  assert.match(route, /evidenceRequiredStages\.includes\(stage\) && note\.length < 30/);
  assert.match(route, /evidenceRequiredStages\.includes\(stage\) && evidenceReference\.length < 6/);
  assert.match(route, /Evidence links must use HTTPS/);
  assert.match(adminPage, /Evidence record reference/);
  assert.match(route, /evidenceReference: evidenceReference \|\| null/);
  assert.match(route, /A deal must be recorded as CONTRACTED before it can be marked FULFILLED/);
  assert.match(route, /A deal must be recorded as FULFILLED before it can be marked WON/);
  assert.match(route, /A WON deal is terminal/);
  assert.match(adminPage, /Milestone evidence note/);
  assert.match(adminPage, /delivery\/acceptance evidence/);
  assert.match(adminPage, /signed record is retained/);
});


test('approved deals support internal responsibilities with explicit owner and due date', () => {
  assert.match(route, /router\.post\('\/broker\/admin\/deals\/:activityId\/actions', requireBrokerAdmin/);
  assert.match(route, /router\.patch\('\/broker\/admin\/deals\/:activityId\/actions\/:actionId', requireBrokerAdmin/);
  assert.match(route, /\['BUYER', 'SUPPLIER', 'BROKER'\]\.includes\(assignedTo\)/);
  assert.match(route, /Only approved introductions can have deal action items/);
  assert.match(route, /BROKER_DEAL_ACTION_UPDATED/);
  assert.match(route, /Completion requires a note of at least 30 characters and an evidence reference/);
  assert.match(route, /Completed action items are immutable/);
  assert.match(adminPage, /Deal responsibilities & fulfillment checklist/);
  assert.match(adminPage, /Assigning a party does not notify them/);
  assert.match(adminPage, /Complete with evidence/);
  assert.match(adminPage, /Add internal task/);
});
