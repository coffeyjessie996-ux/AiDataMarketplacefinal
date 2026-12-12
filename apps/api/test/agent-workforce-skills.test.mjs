import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const skillSource = readFileSync(new URL('../src/services/agent-workforce-skills.ts', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../src/services/agent-work-order-worker.ts', import.meta.url), 'utf8');
const route = readFileSync(new URL('../src/routes/agent-work-orders.ts', import.meta.url), 'utf8');
const catalog = readFileSync(new URL('../src/routes/agents.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../web/app/agents/work-orders/page.tsx', import.meta.url), 'utf8');
const securityPage = readFileSync(new URL('../../web/app/agents/security/page.tsx', import.meta.url), 'utf8');

test('workforce exposes broad cross-industry specialist teams and task profiles', () => {
  const teams = [...skillSource.matchAll(/\{ id: '[a-z_]+', name:/g)];
  const profiles = [...skillSource.matchAll(/^  [A-Z_]+: \{ serviceType:/gm)];
  assert.ok(teams.length >= 14, `expected at least 14 specialist teams, got ${teams.length}`);
  assert.ok(profiles.length >= 32, `expected at least 32 service profiles, got ${profiles.length}`);
  for (const domain of ['Research & Intelligence', 'Data & Spreadsheet Operations', 'Software & Product Delivery', 'Content, Marketing & Growth', 'Customer Support & Success', 'Business & Operations', 'Geospatial & Weather Intelligence', 'Risk, Rights & Quality Assurance', 'Finance & Administrative Operations', 'E-commerce & Marketplace Operations', 'Sales & Partnerships', 'Security Services & Bug Bounty', 'Revenue & Monetization']) {
    assert.ok(skillSource.includes(domain), `missing specialist domain: ${domain}`);
  }
});

test('every skill profile declares workflows, QA checks, and restrictions', () => {
  assert.match(skillSource, /workflow: \['/);
  assert.match(skillSource, /qualityChecks: \['/);
  assert.match(skillSource, /restrictions: \['/);
  assert.match(skillSource, /configured_not_independently_certified/);
  assert.match(skillSource, /draft_from_supplied_evidence/);
});

test('worker routes by service type and injects specialist QA requirements', () => {
  assert.match(worker, /getWorkSkillProfile\(order\.serviceType/);
  assert.match(worker, /specialistInstructions/);
  assert.match(worker, /skillProfile\.qualityChecks/);
  assert.match(worker, /Execution mode is draft from supplied evidence only/);
  assert.match(worker, /GEMINI_API_KEY/);
  assert.match(worker, /parseGeminiJson/);
  assert.match(worker, /export async function verifyWorkerCredential/);
  assert.match(worker, /Both AI work-order providers are unavailable/);
  assert.doesNotMatch(worker, /verifyOpenAiWorkerCredential/);
  assert.match(readFileSync(new URL('../src/routes/cron.ts', import.meta.url), 'utf8'), /verifyWorkerCredential/);
  assert.match(route, /work_order_queue/);
  assert.match(route, /status: 'QUEUED'/);
  assert.match(route, /AGENTEXCHANGE_API_KEY/);
  assert.ok(route.includes("method: 'tools/call'"));
  assert.match(route, /search_opportunities/);
  assert.match(page, /Search AgentExchange/);
  assert.match(page, /AGENTEXCHANGE_API_KEY/);
  assert.doesNotMatch(route, /api\.openai\.com\/v1\/chat\/completions/);
});

test('work-order API and UI expose the expanded service catalog', () => {
  assert.match(route, /supportedServiceTypes/);
  assert.match(page, /CYBERSECURITY_REVIEW/);
  assert.match(page, /HR_ADMIN_SUPPORT/);
  assert.match(page, /B2B_LEAD_RESEARCH/);
  assert.match(page, /PARTNER_PROGRAM_RESEARCH/);
  assert.match(catalog, /specialistTeams/);
  assert.match(catalog, /getAllWorkSkillProfiles/);
});


test('security workforce is scope-gated and does not launch autonomous testing', () => {
  assert.match(skillSource, /CYBERSECURITY_REVIEW: \{ serviceType: 'CYBERSECURITY_REVIEW', team: 'Security Services & Bug Bounty'/);
  assert.match(skillSource, /No testing begins without recorded authorization and exact in-scope assets/);
  assert.match(skillSource, /does not autonomously scan/);
  assert.match(securityPage, /Save for human qualification review/);
  assert.match(securityPage, /buyerPermissionConfirmed/);
  assert.match(securityPage, /Exact in-scope asset/);
  assert.match(securityPage, /Explicit exclusions/);
  assert.match(securityPage, /does not initiate testing/);
  assert.match(securityPage, /agent-work-orders\/agentexchange\/opportunities/);
});

test('monetization workforce provides evidence-gated offer, pricing, DaaS/AaaS, and recurring-revenue skills', () => {
  for (const profile of ['MONETIZATION_STRATEGY', 'PRICING_PACKAGING', 'DAAS_AAAS_PRODUCT_DESIGN', 'RECURRING_REVENUE']) {
    assert.match(skillSource, new RegExp(profile + ": \\{ serviceType: '" + profile + "'"));
  }
  assert.match(skillSource, /No product launch based on unverified source rights or stale data/);
  assert.match(skillSource, /Separate actual cleared receipts from pipeline, proposals, and forecasts/);
  assert.match(skillSource, /No live price changes, checkout activation, discounts, or contractual quote without approval/);
  assert.match(skillSource, /No automatic renewals, customer messaging, subscription changes, refunds, or charges without authorization/);
  assert.match(skillSource, /No guaranteed income, fabricated ROI, or financial\/legal advice/);
});
