-- Shared server-side request counters for Express rate limiting across Vercel instances.
-- Only SHA-256 client-key hashes are stored; no raw IP addresses are persisted.
CREATE TABLE "ApiRateLimitBucket" (
  "key" TEXT NOT NULL,
  "hits" INTEGER NOT NULL DEFAULT 0,
  "resetAt" TIMESTAMP(3) NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ApiRateLimitBucket_pkey" PRIMARY KEY ("key")
);
CREATE INDEX "ApiRateLimitBucket_resetAt_idx" ON "ApiRateLimitBucket"("resetAt");

-- The API accesses this table through its server-side PostgreSQL connection only.
ALTER TABLE "ApiRateLimitBucket" ENABLE ROW LEVEL SECURITY;
