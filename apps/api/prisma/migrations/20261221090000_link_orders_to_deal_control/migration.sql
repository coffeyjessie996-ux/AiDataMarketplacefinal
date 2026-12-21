ALTER TABLE public."DealControlRecord" ADD COLUMN IF NOT EXISTS "orderId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "DealControlRecord_orderId_key" ON public."DealControlRecord" ("orderId");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DealControlRecord_orderId_fkey' AND conrelid = 'public."DealControlRecord"'::regclass) THEN
    ALTER TABLE public."DealControlRecord" ADD CONSTRAINT "DealControlRecord_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES public."Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
