-- Link existing and future bookings to customer accounts by normalized email.
-- Existing bookings are linked only when a matching customer account exists.
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS customer_id INTEGER
  REFERENCES customers(id) ON DELETE SET NULL;

UPDATE bookings b
SET customer_id = c.id
FROM customers c
WHERE b.customer_id IS NULL
  AND LOWER(BTRIM(b.email)) = LOWER(BTRIM(c.email));

CREATE INDEX IF NOT EXISTS idx_bookings_customer_created
  ON bookings(customer_id, created_at DESC)
  WHERE customer_id IS NOT NULL;
