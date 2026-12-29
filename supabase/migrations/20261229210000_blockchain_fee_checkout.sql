ALTER TABLE public."BlockchainFeeLedger"
  ADD COLUMN "stripeCheckoutSessionId" TEXT;
CREATE UNIQUE INDEX "BlockchainFeeLedger_stripeCheckoutSessionId_key"
  ON public."BlockchainFeeLedger"("stripeCheckoutSessionId");
