-- Link future authenticated bookings to customer accounts.
-- Intentionally do not backfill or modify existing booking records.
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS customer_id INTEGER
  REFERENCES customers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_customer_created
  ON bookings(customer_id, created_at DESC)
  WHERE customer_id IS NOT NULL;
