ALTER TABLE "BuyerDemandEvent"
  ADD COLUMN "intentScore" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "intentTier" TEXT NOT NULL DEFAULT 'UNASSESSED',
  ADD COLUMN "intentSignals" JSONB,
  ADD COLUMN "intentScoredAt" TIMESTAMP(3);

CREATE INDEX "BuyerDemandEvent_intentTier_createdAt_idx"
  ON "BuyerDemandEvent"("intentTier", "createdAt");
