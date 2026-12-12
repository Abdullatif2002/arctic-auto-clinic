-- Add appointment time support without changing or deleting existing bookings.
-- Existing bookings keep preferred_time = NULL and do not block newly scheduled slots.

ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS preferred_time TIME;

CREATE INDEX IF NOT EXISTS idx_bookings_schedule
    ON bookings(preferred_date, preferred_time)
    WHERE preferred_time IS NOT NULL AND status IN ('pending', 'approved');
