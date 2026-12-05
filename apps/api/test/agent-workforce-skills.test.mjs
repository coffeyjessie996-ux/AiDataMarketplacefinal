import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getAllWorkSkillProfiles, getWorkSkillProfile, specialistTeams } from '../src/services/agent-workforce-skills.ts';

test('workforce exposes broad cross-industry specialist teams and task profiles', () => {
  assert.ok(specialistTeams.length >= 10);
  assert.ok(getAllWorkSkillProfiles().length >= 24);
  const names = specialistTeams.map(team => team.name).join(' ').toLowerCase();
  for (const domain of ['research', 'data', 'software', 'marketing', 'customer', 'operations', 'geospatial', 'risk', 'finance', 'e-commerce']) {
    assert.ok(names.includes(domain), `missing specialist domain: ${domain}`);
  }
});

test('every skill profile has a workflow, quality checks, and explicit capability limits', () => {
  for (const profile of getAllWorkSkillProfiles()) {
    assert.ok(profile.capabilities.length > 0);
    assert.ok(profile.workflow.length > 0);
    assert.ok(profile.qualityChecks.length > 0);
    assert.equal(profile.executionMode, 'draft_from_supplied_evidence');
    assert.equal(profile.capabilityStatus, 'configured_not_independently_certified');
    assert.ok(profile.restrictions.length > 0);
  }
});

test('work-order service types route to the correct specialist teams', () => {
  assert.equal(getWorkSkillProfile('SOFTWARE_DEVELOPMENT').team, 'Software & Product Delivery');
  assert.equal(getWorkSkillProfile('WEATHER_IMPACT_BRIEF').team, 'Geospatial & Weather Intelligence');
  assert.equal(getWorkSkillProfile('SPREADSHEET_AUTOMATION').team, 'Data & Spreadsheet Operations');
  assert.equal(getWorkSkillProfile('unknown', 'Build Excel inventory tracker').serviceType, 'SPREADSHEET_AUTOMATION');
});

test('production worker uses the selected specialist profile and its QA checks', () => {
  const worker = readFileSync(new URL('../src/services/agent-work-order-worker.ts', import.meta.url), 'utf8');
  assert.match(worker, /getWorkSkillProfile\(order\.serviceType/);
  assert.match(worker, /specialistInstructions/);
  assert.match(worker, /skillProfile\.qualityChecks/);
  assert.match(worker, /draft_from_supplied_evidence|Execution mode is draft from supplied evidence only/);
});

test('work-order API and UI expose the expanded service catalog', () => {
  const route = readFileSync(new URL('../src/routes/agent-work-orders.ts', import.meta.url), 'utf8');
  const page = readFileSync(new URL('../../web/app/agents/work-orders/page.tsx', import.meta.url), 'utf8');
  const catalog = readFileSync(new URL('../src/routes/agents.ts', import.meta.url), 'utf8');
  assert.match(route, /supportedServiceTypes/);
  assert.match(page, /CYBERSECURITY_REVIEW/);
  assert.match(page, /HR_ADMIN_SUPPORT/);
  assert.match(catalog, /specialistTeams/);
  assert.match(catalog, /getAllWorkSkillProfiles/);
});
