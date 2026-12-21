ALTER TABLE public."BuyerDealRoom"
  ADD COLUMN "previewStatus" TEXT NOT NULL DEFAULT 'NOT_SUBMITTED',
  ADD COLUMN "previewSchema" JSONB,
  ADD COLUMN "previewRows" JSONB,
  ADD COLUMN "previewSourceEvidence" TEXT,
  ADD COLUMN "previewPiiReview" TEXT,
  ADD COLUMN "previewVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "previewApprovedByUserId" TEXT,
  ADD COLUMN "previewApprovedAt" TIMESTAMP(3);

ALTER TABLE public."BuyerDealRoom"
  ADD CONSTRAINT "BuyerDealRoom_previewStatus_check"
  CHECK ("previewStatus" IN ('NOT_SUBMITTED', 'PENDING_REVIEW', 'APPROVED', 'REJECTED'));

ALTER TABLE public."BuyerDealRoom"
  ADD CONSTRAINT "BuyerDealRoom_previewVersion_check"
  CHECK ("previewVersion" >= 0);

CREATE INDEX "BuyerDealRoom_previewStatus_idx"
  ON public."BuyerDealRoom"("previewStatus");

