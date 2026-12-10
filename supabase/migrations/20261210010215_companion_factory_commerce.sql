CREATE TABLE "CompanionPurchase" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "stripeCheckoutSessionId" TEXT,
  "stripePaymentIntentId" TEXT,
  "paidAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CompanionPurchase_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CompanionEntitlement" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "purchaseId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "CompanionEntitlement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CompanionProfile" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "profile" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CompanionProfile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CompanionPurchase_stripeCheckoutSessionId_key"
  ON "CompanionPurchase"("stripeCheckoutSessionId");
CREATE UNIQUE INDEX "CompanionPurchase_stripePaymentIntentId_key"
  ON "CompanionPurchase"("stripePaymentIntentId");
CREATE INDEX "CompanionPurchase_userId_status_createdAt_idx"
  ON "CompanionPurchase"("userId", "status", "createdAt");
CREATE INDEX "CompanionPurchase_productId_status_idx"
  ON "CompanionPurchase"("productId", "status");
CREATE UNIQUE INDEX "CompanionEntitlement_userId_productId_key"
  ON "CompanionEntitlement"("userId", "productId");
CREATE INDEX "CompanionEntitlement_purchaseId_idx"
  ON "CompanionEntitlement"("purchaseId");
CREATE INDEX "CompanionProfile_userId_updatedAt_idx"
  ON "CompanionProfile"("userId", "updatedAt");

ALTER TABLE "CompanionPurchase"
  ADD CONSTRAINT "CompanionPurchase_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CompanionEntitlement"
  ADD CONSTRAINT "CompanionEntitlement_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CompanionEntitlement"
  ADD CONSTRAINT "CompanionEntitlement_purchaseId_fkey"
  FOREIGN KEY ("purchaseId") REFERENCES "CompanionPurchase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CompanionProfile"
  ADD CONSTRAINT "CompanionProfile_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CompanionPurchase" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CompanionEntitlement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CompanionProfile" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "CompanionPurchase", "CompanionEntitlement", "CompanionProfile"
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE "CompanionPurchase", "CompanionEntitlement", "CompanionProfile"
  TO service_role;
