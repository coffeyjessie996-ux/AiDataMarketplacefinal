-- The initial migration already creates the marketplace tables, enums,
-- indexes, and foreign keys. This migration only changes the order default.
ALTER TABLE "Order" ALTER COLUMN "status" SET DEFAULT 'PENDING';
