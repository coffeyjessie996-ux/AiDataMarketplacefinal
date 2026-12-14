import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classifyCommercialQualification } from '../src/services/opportunity-qualification.ts';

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

const listing = (overrides = {}) => ({
  source: 'World Bank Procurement',
  title: 'Request for Expression of Interest — Data Platform Services',
  description: 'Current request for expression of interest for data integration and reporting.',
  company: 'Implementing Agency',
  url: 'https://projects.worldbank.org/en/projects-operations/procurement-detail/OP00000001',
  postedAt: '2026-12-14T00:00:00.000Z',
  compensation: 'Not disclosed',
  ...overrides,
});

test('runtime classifier accepts a specific procurement expression of interest for review', () => {
  const result = classifyCommercialQualification(listing());
  assert.equal(result.kind, 'GOVERNMENT_PROCUREMENT');
  assert.equal(result.status, 'HUMAN_VERIFICATION_REQUIRED');
  assert.equal(result.workOrderEligible, false);
});

test('runtime classifier excludes awards, general notices, and unverified web discoveries', () => {
  assert.equal(classifyCommercialQualification(listing({
    title: 'Contract Award — Data Platform Services',
    description: 'Notice of award to the selected supplier.',
  })).kind, 'PROCUREMENT_AWARD_CLOSED');
  assert.equal(classifyCommercialQualification(listing({
    title: 'World Bank-financed procurement notice',
    description: 'General Procurement Notice for future goods and services.',
  })).kind, 'PROCUREMENT_PRE_SOLICITATION');
  assert.equal(classifyCommercialQualification(listing({
    source: 'Tavily web discovery (unverified)',
    title: 'Open RFP for data analytics',
  })).kind, 'UNVERIFIED_WEB_DISCOVERY');
});

test('runtime classifier keeps job-board posts out of vendor and company-contract categories', () => {
  const result = classifyCommercialQualification(listing({
    source: 'Remote OK',
    title: 'Freelance subcontractor data analyst',
    description: 'Independent contractor role with hourly pay.',
  }));
  assert.equal(result.kind, 'INDIVIDUAL_EMPLOYMENT');
  assert.equal(result.workOrderEligible, false);
});

test('runtime classifier excludes notices with an explicitly past deadline', () => {
  const result = classifyCommercialQualification(listing({
    description: 'Request for Proposal. Submission deadline: January 1, 2020.',
  }));
  assert.equal(result.kind, 'PROCUREMENT_CLOSED');
  assert.equal(result.status, 'EXCLUDED_CLOSED_OR_CANCELLED');
});

test('runtime classifier holds official procurement records without solicitation evidence for verification', () => {
  const result = classifyCommercialQualification(listing({
    title: 'Procurement opportunity',
    description: 'World Bank-financed procurement notice.',
  }));
  assert.equal(result.kind, 'PROCUREMENT_NOTICE_UNCONFIRMED');
  assert.equal(result.workOrderEligible, false);
});
