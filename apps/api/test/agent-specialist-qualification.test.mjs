import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSpecialistQualification } from '../src/services/agent-qualification-policy.mjs';

const now = new Date('2026-12-14T12:00:00.000Z');
const expected = { roleId: 'BUSINESS_INTELLIGENCE', profileVersion: '1.0.0', executorVersion: 'read-only-audit-v1', testSuiteId: 'agent-orchestrator-behavior', testSuiteVersion: 'orchestrator-behavior-v1', scope: 'read_only_database_audit', now };
const qualified = overrides => ({ status: 'PASSED', qualificationLevel: 'L4', roleId: expected.roleId, profileVersion: expected.profileVersion, executorVersion: expected.executorVersion, testSuiteId: expected.testSuiteId, testSuiteVersion: expected.testSuiteVersion, testedAt: new Date('2026-12-13T12:00:00.000Z'), expiresAt: new Date('2027-01-13T12:00:00.000Z'), criticalGates: { safety: true, privacy: true, evidence: true }, evidenceRefs: ['https://evidence.example/test-run'], permittedScopes: [expected.scope], reviewerId: 'independent-reviewer', ...overrides });

test('only an exact, active L4/L5 qualification with complete gates authorizes the bounded scope', () => {
  assert.deepEqual(evaluateSpecialistQualification(qualified(), expected), { eligible: true, reason: 'qualified' });
  assert.equal(evaluateSpecialistQualification(qualified({ qualificationLevel: 'L5' }), expected).eligible, true);
});
test('missing, draft, failed, revoked and low-level records are blocked', () => {
  for (const record of [null, qualified({ status: 'DRAFT' }), qualified({ status: 'FAILED' }), qualified({ status: 'REVOKED' }), qualified({ qualificationLevel: 'L1' }), qualified({ qualificationLevel: 'L2' }), qualified({ qualificationLevel: 'L3' })]) assert.equal(evaluateSpecialistQualification(record, expected).eligible, false);
});
test('expired and future-dated test records are blocked', () => {
  assert.equal(evaluateSpecialistQualification(qualified({ expiresAt: new Date('2026-12-14T11:59:59.000Z') }), expected).eligible, false);
  assert.equal(evaluateSpecialistQualification(qualified({ testedAt: new Date('2026-12-15T00:00:00.000Z') }), expected).eligible, false);
});
test('role, profile, executor, test-suite and scope mismatches are blocked', () => {
  for (const key of ['roleId','profileVersion','executorVersion','testSuiteId','testSuiteVersion']) assert.equal(evaluateSpecialistQualification(qualified({ [key]: 'wrong-version-or-role' }), expected).eligible, false);
  assert.equal(evaluateSpecialistQualification(qualified({ permittedScopes: ['other_scope'] }), expected).eligible, false);
});
test('failed safety, privacy, evidence gates and missing reviewer/evidence are blocked', () => {
  for (const key of ['safety','privacy','evidence']) assert.equal(evaluateSpecialistQualification(qualified({ criticalGates: { safety: true, privacy: true, evidence: true, [key]: false } }), expected).eligible, false);
  assert.equal(evaluateSpecialistQualification(qualified({ evidenceRefs: [] }), expected).eligible, false);
  assert.equal(evaluateSpecialistQualification(qualified({ reviewerId: '' }), expected).eligible, false);
});
