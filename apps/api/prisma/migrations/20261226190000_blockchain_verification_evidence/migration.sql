CREATE TABLE "BlockchainVerification" (
  "id" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "chain" TEXT NOT NULL,
  "transactionHash" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "confirmationCount" INTEGER,
  "blockHeight" INTEGER,
  "blockHash" TEXT,
  "provider" TEXT NOT NULL,
  "providerCount" INTEGER NOT NULL DEFAULT 1,
  "verificationLevel" TEXT NOT NULL,
  "evidenceDigest" TEXT NOT NULL,
  "evidencePayload" JSONB NOT NULL,
  "observedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BlockchainVerification_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BlockchainVerification_actorUserId_fkey"
    FOREIGN KEY ("actorUserId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "BlockchainVerification_chain_transactionHash_createdAt_idx"
  ON "BlockchainVerification"("chain", "transactionHash", "createdAt");
CREATE INDEX "BlockchainVerification_actorUserId_createdAt_idx"
  ON "BlockchainVerification"("actorUserId", "createdAt");
CREATE INDEX "BlockchainVerification_state_createdAt_idx"
  ON "BlockchainVerification"("state", "createdAt");

-- Defense in depth: only the trusted server-side database role accesses evidence.
ALTER TABLE public."BlockchainVerification" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public."BlockchainVerification" FROM PUBLIC, anon, authenticated;
