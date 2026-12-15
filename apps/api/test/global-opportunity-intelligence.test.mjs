import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const service = readFileSync(new URL('../src/services/global-opportunity-intelligence.ts', import.meta.url), 'utf8');
const cron = readFileSync(new URL('../src/routes/cron.ts', import.meta.url), 'utf8');
const qualification = readFileSync(new URL('../src/services/opportunity-qualification.ts', import.meta.url), 'utf8');
const scout = readFileSync(new URL('../src/services/opportunity-scout.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../web/app/opportunity-scout/page.tsx', import.meta.url), 'utf8');
const vercel = readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8');

test('global procurement normalization maps official World Bank dates and preserves safe structured fields only', () => {
  assert.match(service, /normalizeWorldBankNotices/);
  assert.match(service, /project_ctry_name/);
  assert.match(service, /noticedate/);
  assert.match(service, /submission_deadline_date/);
  assert.match(service, /submission_deadline_time/);
  assert.match(service, /deadlineTime/);
  assert.doesNotMatch(service, /row\.submission_date\s*\?\?/);
  assert.match(service, /normalizedDate/);
  assert.match(service, /project_implementing_agency/);
  assert.match(service, /procurement_method_name/);
  assert.match(service, /projects\.worldbank\.org/);
  assert.match(service, /notice_type/);
  assert.match(service, /isAwardNotice/);
  assert.doesNotMatch(service, /notice_text/);
});

test('World Bank procurement is collected with the public official API and saved separately', () => {
  assert.match(cron, /search\.worldbank\.org\/api\/v2\/procnotices/);
  assert.match(cron, /fl: 'id,url,notice_type,notice_status,noticedate,submission_deadline_date,submission_deadline_time,/);
  assert.doesNotMatch(cron, /fl: '[^']*submission_date,/);
  assert.match(cron, /supplierName: notice\.buyer === 'Implementing agency not supplied' \? null : notice\.buyer/);
  assert.match(cron, /worldbank_procurement/);
  assert.match(cron, /Global Procurement Scout/);
  assert.match(cron, /No bids, applications, emails or payments are sent/);
  assert.match(vercel, /\/api\/cron\/research\/world-bank-opportunities/);
  assert.match(vercel, /30 1 \* \* \*/);
});

test('daily opportunity snapshots include global procurement records without mixing grants and jobs', () => {
  assert.match(cron, /sam\.gov_opportunities', 'grants\.gov_opportunities', 'worldbank_procurement/);
  assert.match(cron, /World Bank Procurement/);
  assert.match(cron, /persistOpportunityScoutScan\(prisma, inputs, tavilyApiKey \? 4 : 3\)/);
  assert.match(qualification, /source\.includes\('world bank procurement'\)/);
  assert.match(qualification, /GOVERNMENT_PROCUREMENT/);
  assert.match(scout, /Construction & infrastructure/);
  assert.match(scout, /Energy & utilities/);
  assert.match(scout, /Agriculture & food systems/);
  assert.match(scout, /Healthcare & life sciences/);
  assert.match(scout, /Digital, data & technology/);
  assert.match(page, /worldwide across industries/);
});
