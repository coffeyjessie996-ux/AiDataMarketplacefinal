-- Additive orchestration metadata. All columns are nullable or have safe defaults
-- so existing cron and work-order AgentTaskRun rows remain compatible.
ALTER TABLE "AgentTaskRun"
  ADD COLUMN "parentTaskId" TEXT,
  ADD COLUMN "assignedRoleName" TEXT,
  ADD COLUMN "idempotencyKey" TEXT,
  ADD COLUMN "attemptNumber" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "maxAttempts" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "approvalStatus" TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
  ADD COLUMN "blockedReason" TEXT,
  ADD COLUMN "resultSummary" TEXT,
  ADD COLUMN "input" JSONB,
  ADD COLUMN "output" JSONB,
  ADD COLUMN "evidenceRefs" JSONB,
  ADD COLUMN "dependsOnTaskIds" JSONB;

CREATE UNIQUE INDEX "AgentTaskRun_idempotencyKey_key"
  ON "AgentTaskRun"("idempotencyKey");
CREATE INDEX "AgentTaskRun_parentTaskId_createdAt_idx"
  ON "AgentTaskRun"("parentTaskId", "createdAt");
CREATE INDEX "AgentTaskRun_assignedRoleName_status_idx"
  ON "AgentTaskRun"("assignedRoleName", "status");

ALTER TABLE "AgentTaskRun"
  ADD CONSTRAINT "AgentTaskRun_parentTaskId_fkey"
  FOREIGN KEY ("parentTaskId") REFERENCES "AgentTaskRun"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "AgentTaskEvent" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "actorRole" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "payload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AgentTaskEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AgentTaskEvent_taskId_createdAt_idx"
  ON "AgentTaskEvent"("taskId", "createdAt");
CREATE INDEX "AgentTaskEvent_eventType_createdAt_idx"
  ON "AgentTaskEvent"("eventType", "createdAt");

ALTER TABLE "AgentTaskEvent"
  ADD CONSTRAINT "AgentTaskEvent_taskId_fkey"
  FOREIGN KEY ("taskId") REFERENCES "AgentTaskRun"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Event history is internal-only; public Data API access is not granted here.
ALTER TABLE "AgentTaskEvent" ENABLE ROW LEVEL SECURITY;
