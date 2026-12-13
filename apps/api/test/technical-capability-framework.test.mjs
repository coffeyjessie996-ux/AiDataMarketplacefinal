import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const framework = readFileSync(new URL('../src/services/technical-capability-framework.ts', import.meta.url), 'utf8');
const route = readFileSync(new URL('../src/routes/agents.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../web/app/technical-capabilities/page.tsx', import.meta.url), 'utf8');

test('technical capability framework includes all seven requested specialist divisions', () => {
  for (const id of [
    'enterprise_data_engineering',
    'ai_machine_learning',
    'software_api_architecture',
    'business_intelligence_analytics',
    'cybersecurity_privacy_responsible_ai',
    'survey_people_analytics',
    'enterprise_delivery_quality',
  ]) assert.ok(framework.includes(id), `Missing capability division: ${id}`);
});

test('technical capability framework includes key tender technologies and evidence gates', () => {
  for (const skill of ['Microsoft Fabric', 'Python', 'SQL and T-SQL', 'Power BI', 'GDPR', 'MLOps']) {
    assert.ok(framework.includes(skill), `Missing required skill: ${skill}`);
  }
  assert.match(framework, /evidenceToVerify/);
  assert.match(framework, /qualityGates/);
});

test('capabilities are disclosed as configured knowledge, not certified or deployed agents', () => {
  assert.match(framework, /configured_not_independently_certified/);
  assert.match(framework, /draft_from_supplied_evidence/);
  assert.match(framework, /do not establish human credentials/);
  assert.match(route, /technicalCapabilityFramework/);
  assert.match(route, /technicalCapabilityDisclosure/);
  assert.match(page, /Qualified human partner required for professional delivery/);
});
