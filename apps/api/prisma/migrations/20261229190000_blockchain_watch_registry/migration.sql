CREATE TABLE "BlockchainWatch" (
  "id" TEXT NOT NULL,
  "ownerUserId" TEXT NOT NULL,
  "chain" TEXT NOT NULL,
  "transactionHash" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "lastState" TEXT,
  "lastVerificationId" TEXT,
  "lastCheckedAt" TIMESTAMP(3),
  "nextCheckAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BlockchainWatch_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BlockchainWatch_ownerUserId_chain_transactionHash_key" ON public."BlockchainWatch"("ownerUserId", "chain", "transactionHash");
CREATE INDEX "BlockchainWatch_active_nextCheckAt_idx" ON public."BlockchainWatch"("active", "nextCheckAt");
CREATE INDEX "BlockchainWatch_ownerUserId_createdAt_idx" ON public."BlockchainWatch"("ownerUserId", "createdAt");
ALTER TABLE public."BlockchainWatch" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public."BlockchainWatch" FROM PUBLIC, anon, authenticated;
