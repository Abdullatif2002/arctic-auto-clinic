-- Service catalogue
CREATE TABLE IF NOT EXISTS services (
    id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL UNIQUE,
    description TEXT NOT NULL,
    price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Customer bookings
CREATE TABLE IF NOT EXISTS bookings (
    id SERIAL PRIMARY KEY,
    customer_name VARCHAR(150) NOT NULL,
    email VARCHAR(150) NOT NULL,
    phone VARCHAR(30) NOT NULL,
    registration VARCHAR(30) NOT NULL,
    service VARCHAR(150) NOT NULL,
    service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
    preferred_date DATE NOT NULL,
    preferred_time TIME,
    message TEXT,
    status VARCHAR(30) DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Admin accounts
CREATE TABLE IF NOT EXISTS admins (
    id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    email VARCHAR(150) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_bookings_service_id ON bookings(service_id);
CREATE INDEX IF NOT EXISTS idx_bookings_schedule ON bookings(preferred_date, preferred_time)
    WHERE preferred_time IS NOT NULL AND status IN ('pending', 'approved');


-- Booking status audit history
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


-- Customer accounts (self-registration and admin-created accounts)
CREATE TABLE IF NOT EXISTS customers (
    id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    phone VARCHAR(30) NOT NULL,
    password_hash TEXT NOT NULL,
    profile_picture_url TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by_admin_id INTEGER REFERENCES admins(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_customers_email ON customers(LOWER(email));
CREATE INDEX IF NOT EXISTS idx_customers_active ON customers(is_active);


-- Customer-owned vehicles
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


-- Link bookings to customer accounts for customer booking history.
ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL;


CREATE INDEX IF NOT EXISTS idx_bookings_customer_created
    ON bookings(customer_id, created_at DESC)
    WHERE customer_id IS NOT NULL;
