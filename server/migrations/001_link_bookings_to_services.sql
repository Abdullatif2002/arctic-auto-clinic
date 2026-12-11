-- Link bookings to the service catalogue without deleting existing bookings.
-- Run this once against an existing Arctic Auto Clinic database.

ALTER TABLE bookings
    ALTER COLUMN service TYPE VARCHAR(150);

ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS service_id INTEGER;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'bookings_service_id_fkey'
          AND conrelid = 'bookings'::regclass
    ) THEN
        ALTER TABLE bookings
            ADD CONSTRAINT bookings_service_id_fkey
            FOREIGN KEY (service_id)
            REFERENCES services(id)
            ON DELETE SET NULL;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_bookings_service_id
    ON bookings(service_id);
