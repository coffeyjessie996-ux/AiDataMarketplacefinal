-- Buyer Deal Room persistence foundation; no delivery route is enabled by this migration.
CREATE TABLE public."BuyerDealRoom" (
 "id" TEXT PRIMARY KEY, "orderId" TEXT NOT NULL UNIQUE, "datasetId" TEXT NOT NULL,
 "buyerId" TEXT NOT NULL, "vendorId" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'DRAFT',
 "payerStatus" TEXT NOT NULL DEFAULT 'NOT_VERIFIED', "payerName" TEXT, "payerCompany" TEXT, "payerEmail" TEXT,
 "scopeStatus" TEXT NOT NULL DEFAULT 'NOT_SIGNED', "signedScopeReference" TEXT, "signedScopeVersion" INTEGER,
 "signedScopeSignerName" TEXT, "signedScopeSignedAt" TIMESTAMP(3), "agreedFeeCents" INTEGER,
 "currency" TEXT NOT NULL DEFAULT 'USD', "acceptanceStatus" TEXT NOT NULL DEFAULT 'NOT_APPROVED',
 "acceptanceCriteria" TEXT, "paymentStatus" TEXT NOT NULL DEFAULT 'PENDING',
 "paymentVerificationMethod" TEXT, "paymentVerifiedAt" TIMESTAMP(3),
 "adminOverrideReason" TEXT, "adminOverrideEvidenceRef" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "BuyerDealRoom_agreedFeeCents_check" CHECK ("agreedFeeCents" IS NULL OR "agreedFeeCents" >= 0),
 CONSTRAINT "BuyerDealRoom_signedScopeVersion_check" CHECK ("signedScopeVersion" IS NULL OR "signedScopeVersion" > 0),
 CONSTRAINT "BuyerDealRoom_status_check" CHECK ("payerStatus" IN ('NOT_VERIFIED','VERIFIED','FAILED') AND "scopeStatus" IN ('NOT_SIGNED','SIGNED','REJECTED') AND "acceptanceStatus" IN ('NOT_APPROVED','APPROVED','REJECTED') AND "paymentStatus" IN ('PENDING','PAID','REVERSED','OVERRIDDEN'))
);
CREATE TABLE public."BuyerDealRoomAuditEvent" (
 "id" TEXT PRIMARY KEY, "dealRoomId" TEXT NOT NULL REFERENCES public."BuyerDealRoom"("id") ON DELETE RESTRICT,
 "actorType" TEXT NOT NULL, "actorId" TEXT, "eventType" TEXT NOT NULL, "outcome" TEXT NOT NULL,
 "metadata" JSONB, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE public."StripeWebhookEvent" (
 "id" TEXT PRIMARY KEY, "stripeEventId" TEXT NOT NULL UNIQUE, "eventType" TEXT NOT NULL,
 "orderId" TEXT REFERENCES public."Order"("id") ON DELETE SET NULL, "payloadDigest" TEXT,
 "processingStatus" TEXT NOT NULL DEFAULT 'RECEIVED', "outcome" TEXT,
 "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "processedAt" TIMESTAMP(3)
);
CREATE TABLE public."OrganizationBranding" (
 "id" TEXT PRIMARY KEY, "vendorId" TEXT NOT NULL UNIQUE REFERENCES public."User"("id") ON DELETE CASCADE,
 "logoObjectKey" TEXT, "brandColor" TEXT NOT NULL DEFAULT '#1F2937', "legalText" TEXT NOT NULL DEFAULT '',
 "legalTextVersion" INTEGER NOT NULL DEFAULT 1, "updatedByUserId" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "OrganizationBranding_brandColor_check" CHECK ("brandColor" ~ '^#[0-9A-Fa-f]{6}$'),
 CONSTRAINT "OrganizationBranding_legalTextVersion_check" CHECK ("legalTextVersion" > 0)
);
ALTER TABLE public."BuyerDealRoom" ADD CONSTRAINT "BuyerDealRoom_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES public."Order"("id") ON DELETE CASCADE;
ALTER TABLE public."BuyerDealRoom" ADD CONSTRAINT "BuyerDealRoom_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES public."Dataset"("id") ON DELETE CASCADE;
ALTER TABLE public."BuyerDealRoom" ADD CONSTRAINT "BuyerDealRoom_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES public."User"("id") ON DELETE RESTRICT;
ALTER TABLE public."BuyerDealRoom" ADD CONSTRAINT "BuyerDealRoom_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES public."User"("id") ON DELETE RESTRICT;
CREATE INDEX "BuyerDealRoom_buyerId_status_updatedAt_idx" ON public."BuyerDealRoom"("buyerId","status","updatedAt");
CREATE INDEX "BuyerDealRoom_vendorId_status_updatedAt_idx" ON public."BuyerDealRoom"("vendorId","status","updatedAt");
CREATE INDEX "BuyerDealRoom_datasetId_status_idx" ON public."BuyerDealRoom"("datasetId","status");
CREATE INDEX "BuyerDealRoomAuditEvent_dealRoomId_createdAt_idx" ON public."BuyerDealRoomAuditEvent"("dealRoomId","createdAt");
CREATE INDEX "BuyerDealRoomAuditEvent_eventType_createdAt_idx" ON public."BuyerDealRoomAuditEvent"("eventType","createdAt");
CREATE INDEX "StripeWebhookEvent_orderId_receivedAt_idx" ON public."StripeWebhookEvent"("orderId","receivedAt");
CREATE INDEX "StripeWebhookEvent_eventType_receivedAt_idx" ON public."StripeWebhookEvent"("eventType","receivedAt");
CREATE INDEX "StripeWebhookEvent_processingStatus_receivedAt_idx" ON public."StripeWebhookEvent"("processingStatus","receivedAt");
ALTER TABLE public."BuyerDealRoom" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."BuyerDealRoomAuditEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."StripeWebhookEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."OrganizationBranding" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public."BuyerDealRoom", public."BuyerDealRoomAuditEvent", public."StripeWebhookEvent", public."OrganizationBranding" FROM PUBLIC, anon, authenticated;
