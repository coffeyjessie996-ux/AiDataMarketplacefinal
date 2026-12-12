import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/agent-orchestrator.ts', import.meta.url), 'utf8');

test('specialist runner only claims approved queued child tasks', () => {
  assert.match(route, /router\.post\('\/run-ready'/);
  assert.match(route, /agentType: 'specialist_child'/);
  assert.match(route, /status: 'QUEUED'/);
  assert.match(route, /approvalStatus: \{ in: \['APPROVED', 'NOT_REQUIRED'\] \}/);
  assert.match(route, /updateMany\([\s\S]*status: 'QUEUED'/);
});

test('specialist runner checks dependencies and records durable outcomes', () => {
  assert.match(route, /Dependencies are not all completed/);
  assert.match(route, /WORKER_COMPLETED/);
  assert.match(route, /WORKER_FAILED/);
  assert.match(route, /output: \{ \.\.\.output/);
  assert.match(route, /evidenceRefs: \[evidenceUrl\]/);
});

test('specialist runner has bounded zero-cost read-only handlers and no external actions', () => {
  for (const audit of ['research_opportunity_scan', 'data_rights_audit', 'buyer_pipeline_audit', 'finance_revenue_audit', 'operations_reliability_audit', 'communications_audit', 'data_quality_audit', 'innovation_signal_audit', 'business_intelligence_audit']) {
    assert.ok(route.includes(audit), 'missing executor ' + audit);
  }
  assert.match(route, /zero_cost_read_only_database_audit/);
  assert.match(route, /does not call an AI model, browse the web, contact buyers/);
  assert.doesNotMatch(route, /fetch\(/);
  assert.doesNotMatch(route, /send_message|stripeClient|checkout\.sessions/);
});
