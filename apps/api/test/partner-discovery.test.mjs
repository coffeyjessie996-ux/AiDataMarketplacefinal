import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const service = readFileSync(new URL('../src/services/partner-discovery.ts', import.meta.url), 'utf8');
const route = readFileSync(new URL('../src/routes/partner-discovery.ts', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../prisma/migrations/20261214100000_global_partner_discovery/migration.sql', import.meta.url), 'utf8');
const nav = readFileSync(new URL('../../web/app/agents/AgentWorkspaceNav.tsx', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../web/app/partner-discovery/page.tsx', import.meta.url), 'utf8');
const vercel = readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8');

test('partner discovery derives candidates only from attributable supplier research and stores evidence', () => {
  assert.match(route, /supplierResearchRecord\.findMany/);
  assert.match(route, /sourceUrl/);
  assert.match(route, /verificationStatus: 'UNVERIFIED'/);
  assert.match(route, /SUPPLIER_AWARD_RESEARCH/);
});

test('partner matching is limited to procurement-like opportunity records and preserves source URLs', () => {
  assert.match(service, /isProcurementOpportunity/);
  assert.ok(service.includes('grants\\.gov'));
  assert.match(service, /notice of funding opportunity/i);
  assert.ok(service.includes('contract award|award notice|notice of award'));
  assert.match(service, /general procurement notice/);
  assert.match(service, /sources sought|market research|pre\[- \]\?solicitation/);
  assert.match(service, /World Bank source label alone is not enough/);
  assert.match(service, /remote ok\|job board\|tavily\|web discovery\|unverified/);
  assert.match(route, /sourceUrl: item\.sourceUrl/);
  assert.match(route, /verificationStatus: 'VERIFIED'/);
  assert.match(route, /opportunity\.sourceUrl/);
  assert.match(route, /matchReason/);
  assert.match(route, /matchScore/);
});

test('partner outreach is drafted but never sent or contractually binding', () => {
  assert.match(route, /outreach-draft/);
  assert.match(route, /sent: false/);
  assert.match(route, /No exclusivity, fee, contract, work award, or commitment/);
  assert.doesNotMatch(route, /send_message|sendEmail|gmail\.send/i);
});

test('partner records are protected by admin authorization and database RLS', () => {
  assert.match(route, /user\.role !== 'admin'/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL PRIVILEGES/);
  assert.match(schema, /model PartnerCompany/);
  assert.match(schema, /model PartnerCompanyMatch/);
  assert.match(schema, /model PartnerCompanyEvent/);
});

test('partner discovery is accessible from workforce navigation and scheduled daily', () => {
  assert.match(nav, /Global Partner Discovery/);
  assert.match(page, /Global Partner Discovery/);
  assert.match(page, /Verified active/);
  assert.match(vercel, /\/api\/cron\/partners\/discovery/);
});
