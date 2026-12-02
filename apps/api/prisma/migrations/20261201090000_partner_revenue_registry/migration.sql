-- Partner-program registry and auditable commission/revenue ledger.
CREATE TABLE "PartnerOpportunity" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "programType" TEXT NOT NULL,
  "officialUrl" TEXT NOT NULL,
  "termsUrl" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DISCOVERED',
  "eligibilityNotes" TEXT NOT NULL DEFAULT '',
  "rightsNotes" TEXT NOT NULL DEFAULT '',
  "commercialTerms" TEXT NOT NULL DEFAULT '',
  "referralUrl" TEXT,
  "lastCheckedAt" TIMESTAMP(3),
  "approvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PartnerOpportunity_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "PartnerRevenueEvent" (
  "id" TEXT NOT NULL,
  "opportunityId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "amountCents" INTEGER,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "externalRef" TEXT,
  "note" TEXT NOT NULL DEFAULT '',
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PartnerRevenueEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PartnerRevenueEvent_externalRef_key" ON "PartnerRevenueEvent"("externalRef");
CREATE INDEX "PartnerOpportunity_status_updatedAt_idx" ON "PartnerOpportunity"("status", "updatedAt");
CREATE INDEX "PartnerRevenueEvent_opportunityId_occurredAt_idx" ON "PartnerRevenueEvent"("opportunityId", "occurredAt");
CREATE INDEX "PartnerRevenueEvent_eventType_occurredAt_idx" ON "PartnerRevenueEvent"("eventType", "occurredAt");
ALTER TABLE "PartnerRevenueEvent" ADD CONSTRAINT "PartnerRevenueEvent_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "PartnerOpportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Starter records are opportunities only, not approved partnerships or earned revenue.
INSERT INTO "PartnerOpportunity" ("id","name","category","programType","officialUrl","termsUrl","status","eligibilityNotes","rightsNotes","commercialTerms","lastCheckedAt","updatedAt")
VALUES
('partner_biggeo_20261201','BigGeo Data Partner Program','Geospatial data marketplace','DATA_PROVIDER','https://www.biggeo.com/partners/data-partner-program','https://www.biggeo.com/legal/dptos','RIGHTS_REVIEW','Program page describes a free Select tier and marketplace distribution; partner approval and geospatial dataset fit must be confirmed.','Do not submit NWS forecasts or third-party records until redistribution, sublicensing, attribution, and derived-data rights are documented.','Published partner signup page states 75/25 revenue share; exact fee base, payment cadence, and contractual terms must be confirmed in the signed agreement. No revenue assumed.',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('partner_dataco_20261201','Data.co Marketplace Provider Program','Licensed datasets for AI builders','DATA_PROVIDER','https://www.data.co/marketplace/providers/apply','https://www.data.co/dataset-licensing','RIGHTS_REVIEW','Provider application undergoes licensing, provenance, quality, and technical-fit review. Commercial terms are set in a written provider agreement.','Per-dataset, per-channel redistribution rights and provenance must be evidenced before listing. Public availability alone is insufficient.','Revenue share or supplier cost and settlement terms are negotiated in writing; no rate or revenue assumed.',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('partner_wethr_20261201','Wethr.net Affiliate Program','Weather software subscriptions','AFFILIATE','https://wethr.net/affiliates','https://wethr.net/affiliate-agreement','TERMS_REVIEW','Manual approval required. Promotion channels must be disclosed and approved; no spam, self-referrals, coupon sites, or paid search on Wethr brand terms.','Affiliate promotion only; do not scrape, republish, or resell paid Wethr data. Disclose commissions clearly beside every recommendation.','Official agreement: 40% of standard monthly plan price for each of first 3 paid months on qualified Pro/Developer referrals; $50 payout minimum, payable 60 days after month-end; W-9/W-8 and anti-fraud rules apply. No commission after month 3; no earnings assumed.',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);

ALTER TABLE "PartnerOpportunity" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PartnerRevenueEvent" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE "PartnerOpportunity" FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE "PartnerRevenueEvent" FROM PUBLIC, anon, authenticated;
