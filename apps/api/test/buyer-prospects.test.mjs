import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/buyer-prospects.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../web/app/buyer-prospects/page.tsx', import.meta.url), 'utf8');

test('buyer prospect queue is admin-only and stores business contact details behind separate permission gates', () => {
  assert.match(route, /user\.role !== 'admin'/);
  assert.match(route, /source: 'buyer_prospect_research'/);
  assert.match(route, /email: z\.string\(\)\.email/);
  assert.match(route, /externalContactAllowed: false/);
  assert.match(route, /sourceKey/);
});

test('buyer intent and consent remain separate verification gates', () => {
  assert.match(route, /buyerIntentStatus: input\.buyerIntentEvidenceUrl \? 'EVIDENCE_REVIEW_REQUIRED' : 'NOT_VERIFIED'/);
  assert.match(route, /consentStatus: 'NOT_GRANTED'/);
  assert.match(route, /notes\.externalContactAllowed = notes\.buyerIntentStatus === 'VERIFIED' && notes\.consentStatus === 'VERIFIED'/);
  assert.match(route, /buyerIntentVerified/);
  assert.match(route, /consentVerified/);
});

test('outreach drafts and sends require verified buyer intent, separate permission, suppression checks, and verified contact', () => {
  assert.match(route, /router\.post\('\/:id\/outreach-draft'/);
  assert.match(route, /notes\.buyerIntentStatus !== 'VERIFIED'/);
  assert.match(route, /notes\.consentStatus !== 'VERIFIED'/);
  assert.match(route, /notes\.externalContactAllowed !== true/);
  assert.match(route, /emailSuppression\.findUnique/);
  const gmail = readFileSync(new URL('../src/routes/gmail.ts', import.meta.url), 'utf8');
  assert.match(gmail, /Buyer prospect outreach is blocked until buyer intent and separate contact permission are verified/);
  assert.match(gmail, /EMAIL_SENDING_ENABLED !== 'true'/);
  assert.match(gmail, /sendCount: \{ lt: 5 \}/);
});

test('bid readiness requires configured owner limits and verified eligibility, scope, rights, delivery, and terms', () => {
  assert.match(route, /AI_BID_MAX_VALUE_CENTS/);
  assert.match(route, /AI_BID_MIN_MARGIN_PERCENT/);
  assert.match(route, /AI_BID_ALLOWED_CATEGORIES/);
  assert.match(route, /eligibilityConfirmed: z\.literal\(true\)/);
  assert.match(route, /dataRightsConfirmed: z\.literal\(true\)/);
  assert.match(route, /READY_FOR_PORTAL_ADAPTER/);
  assert.match(route, /NOT_SUBMITTED/);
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

test('AI scout uses evidence-backed public research with a concurrency-safe daily cap', () => {
  assert.match(route, /router\.post\('\/scout\/run'/);
  assert.match(route, /gpt-5-search-api/);
  assert.match(route, /GEMINI_API_KEY/);
  assert.match(route, /GEMINI_BUYER_EVIDENCE_MODEL/);
  assert.match(route, /google_search: \{\}/);
  assert.match(route, /researchModel = model/);
  assert.match(route, /if \(!openAiKey && !geminiKey\)/);
  assert.match(route, /buyerProspectScoutAttemptAt/);
  assert.match(route, /usaspending\.gov/);
  assert.match(route, /status: \{ in: \['RUNNING', 'COMPLETED', 'FAILED'\] \}/);
  assert.ok(route.includes("await tx.$executeRawUnsafe('DO $$ BEGIN PERFORM pg_advisory_xact_lock(5512307); END $$')"));
  assert.match(route, /recordsSaved/);
});

test('AI scout requires cited HTTPS official-company evidence and never infers buyer intent', () => {
  assert.match(route, /protocol === 'https:'/);
  assert.match(route, /sameOfficialDomain/);
  assert.match(route, /full-time headcount/);
  assert.match(route, /buyerIntentStatus: 'NOT_VERIFIED'/);
  assert.match(route, /consentStatus: 'NOT_GRANTED'/);
  assert.match(route, /externalContactAllowed: false/);
});

test('buyer prospect page exposes a deliberate AI research action and daily limit notice', () => {
  assert.match(page, /Run AI research scout/);
  assert.match(page, /scout\/run/);
  assert.match(page, /One run per UTC day/);
});

test('AI scout excludes sensitive government, defense, and regulated supplier work', () => {
  assert.match(route, /541512/);
  assert.match(route, /sensitiveOrRegulatedWork/);
  assert.match(route, /do not qualify those organizations/);
  assert.match(route, /Department of Defense/);
  assert.match(route, /Department of Energy/);
  assert.match(page, /excludes sensitive or regulated work/);
});

test('AI scout requires a structured sensitive-work classification from the research model', () => {
  assert.match(route, /sensitiveOrRegulatedWork, dataEvidenceUrl/);
  assert.match(route, /data\.sensitiveOrRegulatedWork \|\| !data\.hasRelevantData/);
});

test('scout does not mark a supplier as attempted when the web-search API fails', () => {
  assert.ok(route.indexOf("await prisma.$executeRawUnsafe") > route.indexOf("if (!response.ok)"));
});


test('buyer prospect verification actions provide visible validation and save feedback', () => {
  assert.match(page, /setReviewFeedback/);
  assert.match(page, /Saving review/);
  assert.match(page, /Save failed:/);
  assert.match(page, /Saved successfully/);
  assert.match(page, /type="button" disabled=\{!!reviewing/);
  assert.match(page, /role="status" aria-live="polite"/);
});

test('bid readiness attaches only to the exact saved SAM.gov solicitation and requires the official URL as evidence', () => {
  assert.match(route, /source: \{ in: \['buyer_prospect_research', 'SAM\.gov'\] \}/);
  assert.match(route, /lead\.website !== input\.solicitationUrl/);
  assert.match(route, /official solicitation URL in the supporting evidence list/);
});

