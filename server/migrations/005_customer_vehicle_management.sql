-- Customer-owned vehicles for the customer vehicle management API.
CREATE TABLE IF NOT EXISTS customer_vehicles (
    id SERIAL PRIMARY KEY,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    make VARCHAR(100) NOT NULL,
    model VARCHAR(100) NOT NULL,
    registration VARCHAR(30) NOT NULL,
    year INTEGER CHECK (year IS NULL OR (year >= 1886 AND year <= 2100)),
    color VARCHAR(50),
    nickname VARCHAR(80),
    created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- A customer cannot add the same registration more than once.
CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_vehicles_customer_registration
    ON customer_vehicles (customer_id, LOWER(registration));

CREATE INDEX IF NOT EXISTS idx_customer_vehicles_customer_id
    ON customer_vehicles (customer_id);
