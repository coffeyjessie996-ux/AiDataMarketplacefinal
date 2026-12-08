-- Keep internal application tables inaccessible through the public Supabase Data API.
-- The application accesses these records through the server-side Prisma connection.
REVOKE ALL PRIVILEGES ON TABLE
  public."AgentWorkOrder",
  public."AgentWorkOrderEvent",
  public."ApiRateLimitBucket",
  public."BrokerCommissionReceipt",
  public."BrokerCommissionReceiptEvent",
  public."OpportunityScoutItem",
  public."OpportunityScoutScan",
  public."OpportunityScoutScanItem"
FROM PUBLIC, anon, authenticated;

-- Cover the two foreign keys flagged by the database performance advisor.
CREATE INDEX IF NOT EXISTS "AgentExchangeContract_applicationId_idx"
  ON public."AgentExchangeContract" ("applicationId");

CREATE INDEX IF NOT EXISTS "OutboundEmail_leadId_idx"
  ON public."OutboundEmail" ("leadId");
