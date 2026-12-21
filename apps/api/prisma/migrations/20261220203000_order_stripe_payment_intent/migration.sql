-- Persist Stripe payment intent references so signed refund events can revoke paid delivery.
ALTER TABLE public."Order" ADD COLUMN "stripePaymentIntentId" TEXT;
CREATE UNIQUE INDEX "Order_stripePaymentIntentId_key" ON public."Order"("stripePaymentIntentId");
