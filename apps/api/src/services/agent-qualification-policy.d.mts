export type SpecialistQualificationExpectation = {
  roleId: string; profileVersion: string; executorVersion: string;
  testSuiteId: string; testSuiteVersion: string; scope: string; now?: Date;
};
export function evaluateSpecialistQualification(record: unknown, expected: SpecialistQualificationExpectation): { eligible: boolean; reason: string };
