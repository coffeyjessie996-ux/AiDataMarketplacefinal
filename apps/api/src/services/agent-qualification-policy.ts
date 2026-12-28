export function evaluateSpecialistQualification(record: any, expected: any) {
  if (!record) return { eligible: false, reason: 'missing' };
  if (record.status !== 'PASSED') return { eligible: false, reason: 'status' };
  if (!['L4', 'L5'].includes(record.qualificationLevel)) return { eligible: false, reason: 'level' };
  for (const key of ['roleId', 'profileVersion', 'executorVersion', 'testSuiteId', 'testSuiteVersion']) {
    if (record[key] !== expected[key]) return { eligible: false, reason: key };
  }
  const expiresAt = new Date(record.expiresAt).getTime();
  const testedAt = new Date(record.testedAt).getTime();
  const now = new Date(expected.now ?? Date.now()).getTime();
  if (!Number.isFinite(expiresAt) || expiresAt <= now || !Number.isFinite(testedAt) || testedAt > now) return { eligible: false, reason: 'expiry_or_test_time' };
  const gates = record.criticalGates;
  if (!gates || gates.safety !== true || gates.privacy !== true || gates.evidence !== true) return { eligible: false, reason: 'critical_gate' };
  if (!Array.isArray(record.evidenceRefs) || record.evidenceRefs.length === 0) return { eligible: false, reason: 'evidence' };
  if (!Array.isArray(record.permittedScopes) || !record.permittedScopes.includes(expected.scope)) return { eligible: false, reason: 'scope' };
  if (typeof record.reviewerId !== 'string' || !record.reviewerId.trim()) return { eligible: false, reason: 'reviewer' };
  return { eligible: true, reason: 'qualified' };
}
