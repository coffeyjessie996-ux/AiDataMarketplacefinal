import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const service = readFileSync(new URL('../src/services/opportunity-qualification.ts', import.meta.url), 'utf8');
const route = readFileSync(new URL('../src/routes/agents.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../web/app/opportunity-scout/page.tsx', import.meta.url), 'utf8');

test('qualification separates grants from paid service procurement', () => {
  assert.match(service, /GRANT_NOT_SERVICE_CONTRACT/);
  assert.match(service, /A grant notice is an application opportunity, not a purchase order/);
  assert.match(service, /GOVERNMENT_PROCUREMENT/);
});

test('employment and individual contractor postings cannot become AI work orders', () => {
  assert.match(service, /NOT_AGENT_DELIVERABLE_EMPLOYMENT/);
  assert.match(service, /INDIVIDUAL_CONTRACT_NOT_VENDOR_PROOF/);
  assert.match(service, /not paid work the marketplace can assign to its AI workforce/);
  assert.match(service, /workOrderEligible: false/);
});

test('potential vendor work remains blocked pending human verification', () => {
  assert.match(service, /TASK_VENDOR_OR_SUBCONTRACT/);
  assert.match(service, /HUMAN_VERIFICATION_REQUIRED/);
  assert.match(service, /humanApprovalRequired: true/);
  assert.match(service, /Verify the named contracting party/);
});

test('qualification scores are not represented as win probability or revenue', () => {
  assert.match(service, /not win probability, revenue, or profit/);
  assert.match(route, /qualification: classifyCommercialQualification/);
  assert.match(route, /readyForWorkOrder: 0/);
});

test('dashboard displays blockers, payment model, and work-order exclusion', () => {
  assert.match(page, /Commercial qualification gate/);
  assert.match(page, /Payment model/);
  assert.match(page, /Why this is not ready/);
  assert.match(page, /Work-order eligible from raw listing: no/);
});

test('non-buyer research is classified separately and excluded from the active commercial shortlist', () => {
  assert.match(service, /UNVERIFIED_WEB_DISCOVERY/);
  assert.match(service, /PROCUREMENT_AWARD_CLOSED/);
  assert.match(service, /PROCUREMENT_PRE_SOLICITATION/);
  assert.match(service, /PROCUREMENT_CLOSED/);
  assert.match(service, /PROCUREMENT_NOTICE_UNCONFIRMED/);
  assert.match(service, /deadlinePassed/);
  assert.match(service, /EXCLUDED_ALREADY_AWARDED/);
  assert.match(route, /const commercialRows = rows\.filter/);
  assert.match(route, /awardsExcluded:/);
  assert.match(route, /unconfirmedProcurementNotices:/);
  assert.match(route, /unverifiedWebDiscoveries:/);
  assert.match(page, /Awards excluded/);
  assert.match(page, /Procurement type unconfirmed/);
  assert.match(page, /Unverified web discoveries/);
  assert.match(page, /kept out of the active commercial shortlist/);
});
