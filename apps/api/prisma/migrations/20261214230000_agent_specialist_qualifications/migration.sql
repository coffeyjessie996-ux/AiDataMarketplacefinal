CREATE TABLE "AgentSpecialistQualification" (
  "id" TEXT NOT NULL,
  "roleId" TEXT NOT NULL,
  "profileVersion" TEXT NOT NULL,
  "qualificationLevel" TEXT NOT NULL,
  "testSuiteId" TEXT NOT NULL,
  "testSuiteVersion" TEXT NOT NULL,
  "executorVersion" TEXT NOT NULL,
  "reviewerId" TEXT NOT NULL,
  "criterionScores" JSONB NOT NULL,
  "criticalGates" JSONB NOT NULL,
  "evidenceRefs" JSONB NOT NULL,
  "testedAt" TIMESTAMP(3) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "limitations" JSONB NOT NULL,
  "permittedScopes" JSONB NOT NULL,
  "reviewerNote" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AgentSpecialistQualification_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AgentSpecialistQualification_roleId_status_expiresAt_idx"
  ON "AgentSpecialistQualification"("roleId", "status", "expiresAt");
CREATE INDEX "AgentSpecialistQualification_profileVersion_executorVersion_testSuiteVersion_idx"
  ON "AgentSpecialistQualification"("profileVersion", "executorVersion", "testSuiteVersion");
CREATE INDEX "AgentSpecialistQualification_qualificationLevel_status_idx"
  ON "AgentSpecialistQualification"("qualificationLevel", "status");

-- Qualification records are internal control evidence, not public application data.
ALTER TABLE "AgentSpecialistQualification" ENABLE ROW LEVEL SECURITY;
