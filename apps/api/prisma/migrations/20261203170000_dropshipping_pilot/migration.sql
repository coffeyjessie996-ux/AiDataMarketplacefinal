CREATE TABLE "DropshipSupplier" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "website" TEXT NOT NULL,
  "contactEmail" TEXT,
  "termsUrl" TEXT,
  "fulfillmentRegions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "shippingDaysMin" INTEGER,
  "shippingDaysMax" INTEGER,
  "returnPolicy" TEXT NOT NULL DEFAULT '',
  "verificationStatus" TEXT NOT NULL DEFAULT 'UNVERIFIED',
  "resaleRightsStatus" TEXT NOT NULL DEFAULT 'UNCONFIRMED',
  "evidenceNote" TEXT NOT NULL DEFAULT '',
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DropshipSupplier_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DropshipProductCandidate" (
  "id" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "sourceUrl" TEXT NOT NULL,
  "demandEvidenceUrl" TEXT,
  "supplierCostCents" INTEGER NOT NULL,
  "shippingCostCents" INTEGER NOT NULL,
  "sellingPriceCents" INTEGER NOT NULL,
  "marketingCostCents" INTEGER NOT NULL DEFAULT 0,
  "paymentFixedFeeCents" INTEGER NOT NULL DEFAULT 30,
  "platformFeeBps" INTEGER NOT NULL DEFAULT 0,
  "paymentFeeBps" INTEGER NOT NULL DEFAULT 290,
  "refundReserveBps" INTEGER NOT NULL DEFAULT 300,
  "taxReserveBps" INTEGER NOT NULL DEFAULT 0,
  "estimatedNetCents" INTEGER NOT NULL,
  "estimatedMarginBps" INTEGER NOT NULL,
  "inventoryCheckedAt" TIMESTAMP(3),
  "rightsStatus" TEXT NOT NULL DEFAULT 'UNCONFIRMED',
  "reviewStatus" TEXT NOT NULL DEFAULT 'REVIEW_REQUIRED',
  "notes" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DropshipProductCandidate_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DropshipProductCandidate_supplierId_fkey"
    FOREIGN KEY ("supplierId") REFERENCES "DropshipSupplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "DropshipSupplier_verificationStatus_resaleRightsStatus_idx"
  ON "DropshipSupplier"("verificationStatus", "resaleRightsStatus");
CREATE INDEX "DropshipProductCandidate_supplierId_reviewStatus_idx"
  ON "DropshipProductCandidate"("supplierId", "reviewStatus");
CREATE INDEX "DropshipProductCandidate_estimatedMarginBps_idx"
  ON "DropshipProductCandidate"("estimatedMarginBps");
CREATE INDEX "DropshipProductCandidate_createdAt_idx"
  ON "DropshipProductCandidate"("createdAt");

ALTER TABLE "DropshipSupplier" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DropshipSupplier" FORCE ROW LEVEL SECURITY;
ALTER TABLE "DropshipProductCandidate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DropshipProductCandidate" FORCE ROW LEVEL SECURITY;
