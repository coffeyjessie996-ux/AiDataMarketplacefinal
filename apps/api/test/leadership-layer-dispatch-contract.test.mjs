import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/agents.ts', import.meta.url), 'utf8');

test('CEO dispatch includes product management, unified RevOps and governance council roles', () => {
  assert.match(route, /Data Product Management Agent/);
  assert.match(route, /Unified Revenue Operations Agent/);
  assert.match(route, /Cross-Functional Governance Council/);
  assert.match(route, /CEO assigned eleven bounded cross-functional specialist audits/);
});

test('leadership audits use existing records and disclose missing capabilities', () => {
  assert.match(route, /datasetRightsReview\.count\(\)/);
  assert.match(route, /dedicated owner assignment, freshness\/completeness evidence and SLA tracking are not yet represented/);
  assert.match(route, /Cohort-based net dollar retention, metered API consumption, and support-ticket accuracy\/churn metrics are unavailable/);
  assert.match(route, /does not establish legal approval, consent completeness, privacy compliance, or a formal council decision/);
});

test('leadership dispatch remains read-only and preserves governance restrictions', () => {
  assert.match(route, /mode: 'read_only_specialist_dispatch'/);
  assert.match(route, /publicationAllowed: false/);
  assert.match(route, /paymentExecutionAllowed: false/);
  assert.match(route, /productionDeploymentAllowed: false/);
});
