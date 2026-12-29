ALTER TABLE public."BlockchainCommercialAgreement"
  ALTER COLUMN "acceptedByUserId" DROP NOT NULL,
  ALTER COLUMN "acceptedAt" DROP NOT NULL;
