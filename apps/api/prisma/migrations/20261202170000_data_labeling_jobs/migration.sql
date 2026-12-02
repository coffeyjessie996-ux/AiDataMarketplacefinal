CREATE TABLE "LabelingJob" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "serviceType" TEXT NOT NULL,
  "projectTitle" TEXT NOT NULL,
  "brief" TEXT NOT NULL,
  "recordCount" INTEGER NOT NULL,
  "outputFormat" TEXT NOT NULL,
  "dataSourceDescription" TEXT NOT NULL,
  "dueDate" TIMESTAMP(3),
  "rightsConfirmedAt" TIMESTAMP(3) NOT NULL,
  "noSensitiveDataConfirmedAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'REQUESTED',
  "quoteAmountCents" INTEGER,
  "quotedAt" TIMESTAMP(3),
  "adminNote" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LabelingJob_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LabelingJobEvent" (
  "id" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LabelingJobEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LabelingJob_customerId_createdAt_idx" ON "LabelingJob"("customerId", "createdAt");
CREATE INDEX "LabelingJob_status_createdAt_idx" ON "LabelingJob"("status", "createdAt");
CREATE INDEX "LabelingJobEvent_jobId_createdAt_idx" ON "LabelingJobEvent"("jobId", "createdAt");
ALTER TABLE "LabelingJob" ADD CONSTRAINT "LabelingJob_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LabelingJobEvent" ADD CONSTRAINT "LabelingJobEvent_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "LabelingJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LabelingJob" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LabelingJobEvent" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE "LabelingJob" FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE "LabelingJobEvent" FROM PUBLIC, anon, authenticated;
