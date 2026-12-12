-- Add booking status history without changing existing booking records.
CREATE TABLE IF NOT EXISTS booking_status_history (
    id SERIAL PRIMARY KEY,
    booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    previous_status VARCHAR(30),
    new_status VARCHAR(30) NOT NULL,
    changed_by_admin_id INTEGER REFERENCES admins(id) ON DELETE SET NULL,
    note TEXT,
    changed_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_booking_status_history_booking_id
    ON booking_status_history(booking_id, changed_at);

-- Record each existing booking's current status as its starting point.
INSERT INTO booking_status_history
    (booking_id, previous_status, new_status, note, changed_at)
SELECT b.id, NULL, b.status, 'Initial status recorded during lifecycle migration',
       COALESCE(b.created_at, CURRENT_TIMESTAMP)
FROM bookings b
WHERE NOT EXISTS (
    SELECT 1
    FROM booking_status_history h
    WHERE h.booking_id = b.id
      AND h.previous_status IS NULL
      AND h.note = 'Initial status recorded during lifecycle migration'
);
