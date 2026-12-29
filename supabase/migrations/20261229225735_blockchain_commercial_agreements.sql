CREATE TABLE "BlockchainCommercialAgreement" (
  "id" TEXT NOT NULL,
  "customerUserId" TEXT NOT NULL,
  "customerFeeCents" INTEGER NOT NULL,
  "platformShareBps" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "pricingPlanVersion" TEXT NOT NULL,
  "signedScopeReference" TEXT NOT NULL,
  "acceptedByUserId" TEXT NOT NULL,
  "acceptedAt" TIMESTAMP(3) NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BlockchainCommercialAgreement_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BlockchainCommercialAgreement_customerUserId_active_createdAt_idx"
  ON public."BlockchainCommercialAgreement"("customerUserId", "active", "createdAt");
ALTER TABLE public."BlockchainCommercialAgreement" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public."BlockchainCommercialAgreement" FROM PUBLIC, anon, authenticated;
