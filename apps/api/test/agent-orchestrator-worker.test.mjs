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
  assert.match(route, /reason: 'dependencies'/);
  assert.match(route, /parentTaskId: current\.parentTaskId/);
  assert.match(route, /WORKER_COMPLETED/);
  assert.match(route, /WORKER_FAILED/);
  assert.match(route, /output:\s*\{\s*\.\.\.output/);
  assert.match(route, /resultLinkType: 'internal_task_navigation_not_acceptance_evidence'/);
  assert.match(route, /evidenceRefs: \[\] as any/);
  assert.doesNotMatch(route, /evidenceRefs: \[evidenceUrl\]/);
  assert.match(route, /agentSpecialistQualification\.findFirst/);
  assert.match(route, /isolationLevel: 'Serializable'/);
});

test('specialist runner has bounded zero-cost read-only handlers and no external actions', () => {
  for (const audit of ['research_opportunity_scan', 'data_rights_audit', 'buyer_pipeline_audit', 'finance_revenue_audit', 'operations_reliability_audit', 'communications_audit', 'data_quality_audit', 'innovation_signal_audit', 'business_intelligence_audit', 'monetization_strategy', 'pricing_packaging', 'daas_aaas_product_design', 'recurring_revenue']) {
    assert.ok(route.includes(audit), 'missing executor ' + audit);
  }
  assert.match(route, /zero_cost_read_only_database_audit/);
  assert.match(route, /does not call an AI model, browse the web, contact buyers/);
  assert.doesNotMatch(route, /fetch\(/);
  assert.doesNotMatch(route, /send_message|stripeClient|checkout\.sessions/);
});

test('monetization executors produce evidence-gated drafts without changing commercial state', () => {
  for (const field of [
    'recommendedFirstOffer',
    'draftPackages',
    'priceFloorFormula',
    'productCandidates',
    'releaseGates',
    'pilotToRetainerPath',
    'metricsToTrack',
  ]) {
    assert.ok(route.includes(field), 'missing monetization output ' + field);
  }
  assert.match(route, /NOT_VALIDATED/);
  assert.match(route, /NOT_CERTIFIED_BY_THIS_AUDIT/);
  assert.match(route, /DRAFT_NOT_A_QUOTE/);
  assert.match(route, /No automatic renewal/);
  assert.doesNotMatch(route, /stripeClient|checkout\.sessions|send_message|fetch\(/);
});
