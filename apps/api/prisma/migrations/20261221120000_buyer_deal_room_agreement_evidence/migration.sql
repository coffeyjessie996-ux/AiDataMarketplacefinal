-- Versioned, immutable evidence for scope and acceptance-criteria assent.
ALTER TABLE public."BuyerDealRoom"
  ADD COLUMN "scopeText" TEXT,
  ADD COLUMN "scopeReference" TEXT,
  ADD COLUMN "scopeVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "scopeHash" TEXT,
  ADD COLUMN "scopeLegalTextVersion" INTEGER,
  ADD COLUMN "scopeLegalTextHash" TEXT,
  ADD COLUMN "acceptanceVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "acceptanceHash" TEXT,
  ADD COLUMN "acceptanceLegalTextVersion" INTEGER,
  ADD COLUMN "acceptanceLegalTextHash" TEXT;
ALTER TABLE public."BuyerDealRoom" DROP CONSTRAINT IF EXISTS "BuyerDealRoom_status_check";
ALTER TABLE public."BuyerDealRoom" ADD CONSTRAINT "BuyerDealRoom_status_check" CHECK (
  "payerStatus" IN ('NOT_VERIFIED','VERIFIED','FAILED')
  AND "scopeStatus" IN ('NOT_SIGNED','PENDING_SIGNATURE','SIGNED','REJECTED')
  AND "acceptanceStatus" IN ('NOT_APPROVED','PENDING_SIGNATURE','APPROVED','REJECTED')
  AND "paymentStatus" IN ('PENDING','PAID','REVERSED','OVERRIDDEN')
);
CREATE TABLE public."BuyerDealRoomAgreement" (
  "id" TEXT PRIMARY KEY,
  "dealRoomId" TEXT NOT NULL REFERENCES public."BuyerDealRoom"("id") ON DELETE RESTRICT,
  "documentType" TEXT NOT NULL,
  "partyRole" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL REFERENCES public."User"("id") ON DELETE RESTRICT,
  "signerName" TEXT NOT NULL,
  "documentVersion" INTEGER NOT NULL,
  "documentHash" TEXT NOT NULL,
  "legalTextVersion" INTEGER NOT NULL,
  "legalTextHash" TEXT NOT NULL,
  "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BuyerDealRoomAgreement_type_check" CHECK ("documentType" IN ('SCOPE','ACCEPTANCE_CRITERIA')),
  CONSTRAINT "BuyerDealRoomAgreement_party_check" CHECK ("partyRole" IN ('BUYER','VENDOR')),
  CONSTRAINT "BuyerDealRoomAgreement_version_check" CHECK ("documentVersion" > 0 AND "legalTextVersion" > 0),
  CONSTRAINT "BuyerDealRoomAgreement_hash_check" CHECK ("documentHash" ~ '^[0-9a-f]{64}),
  CONSTRAINT "BuyerDealRoomAgreement_signer_check" CHECK (length(trim("signerName")) BETWEEN 2 AND 160),
  CONSTRAINT "BuyerDealRoomAgreement_unique_party_version" UNIQUE ("dealRoomId","documentType","partyRole","documentVersion")
);
CREATE INDEX "BuyerDealRoomAgreement_room_document_version_idx" ON public."BuyerDealRoomAgreement"("dealRoomId","documentType","documentVersion");
CREATE INDEX "BuyerDealRoomAgreement_actor_acceptedAt_idx" ON public."BuyerDealRoomAgreement"("actorUserId","acceptedAt");
ALTER TABLE public."BuyerDealRoomAgreement" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public."BuyerDealRoomAgreement" FROM PUBLIC, anon, authenticated;
 AND "legalTextHash" ~ '^[0-9a-f]{64}),
  CONSTRAINT "BuyerDealRoomAgreement_signer_check" CHECK (length(trim("signerName")) BETWEEN 2 AND 160),
  CONSTRAINT "BuyerDealRoomAgreement_unique_party_version" UNIQUE ("dealRoomId","documentType","partyRole","documentVersion")
);
CREATE INDEX "BuyerDealRoomAgreement_room_document_version_idx" ON public."BuyerDealRoomAgreement"("dealRoomId","documentType","documentVersion");
CREATE INDEX "BuyerDealRoomAgreement_actor_acceptedAt_idx" ON public."BuyerDealRoomAgreement"("actorUserId","acceptedAt");
ALTER TABLE public."BuyerDealRoomAgreement" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public."BuyerDealRoomAgreement" FROM PUBLIC, anon, authenticated;
),
  CONSTRAINT "BuyerDealRoomAgreement_signer_check" CHECK (length(trim("signerName")) BETWEEN 2 AND 160),
  CONSTRAINT "BuyerDealRoomAgreement_unique_party_version" UNIQUE ("dealRoomId","documentType","partyRole","documentVersion")
);
CREATE INDEX "BuyerDealRoomAgreement_room_document_version_idx" ON public."BuyerDealRoomAgreement"("dealRoomId","documentType","documentVersion");
CREATE INDEX "BuyerDealRoomAgreement_actor_acceptedAt_idx" ON public."BuyerDealRoomAgreement"("actorUserId","acceptedAt");
ALTER TABLE public."BuyerDealRoomAgreement" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public."BuyerDealRoomAgreement" FROM PUBLIC, anon, authenticated;
