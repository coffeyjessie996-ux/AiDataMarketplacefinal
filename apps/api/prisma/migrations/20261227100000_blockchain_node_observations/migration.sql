CREATE TABLE "BlockchainNodeObservation" (
  "id" TEXT NOT NULL,
  "chain" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "endpointHost" TEXT NOT NULL,
  "blockHeight" BIGINT NOT NULL,
  "blockHash" TEXT NOT NULL,
  "parentHash" TEXT,
  "eventType" TEXT NOT NULL DEFAULT 'TIP_OBSERVED',
  "previousBlockHeight" BIGINT,
  "previousBlockHash" TEXT,
  "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BlockchainNodeObservation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BlockchainNodeObservation_chain_provider_observedAt_idx"
  ON public."BlockchainNodeObservation"("chain", "provider", "observedAt");
CREATE INDEX "BlockchainNodeObservation_eventType_observedAt_idx"
  ON public."BlockchainNodeObservation"("eventType", "observedAt");
ALTER TABLE public."BlockchainNodeObservation" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public."BlockchainNodeObservation" FROM PUBLIC, anon, authenticated;
