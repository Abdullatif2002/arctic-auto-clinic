
require('dotenv').config()

const express = require('express')
const cors = require('cors')
const { Pool } = require('pg')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const Stripe = require('stripe')
const authenticateAdmin = require('./authMiddleware')
const authenticateCustomer = require('./customerAuthMiddleware')

const app = express()
const PORT = process.env.PORT || 5000

const allowedOrigins = [
  'http://localhost:5173',
  process.env.FRONTEND_URL,
].filter(Boolean)

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  }),
)

// Stripe webhook must receive the untouched request body for signature verification.
app.post('/api/payments/stripe/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const stripeSecret = process.env.STRIPE_SECRET_KEY
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET
  if (!stripeSecret || !webhookSecret) {
    return res.status(503).json({ success: false, message: 'Stripe webhook is not configured.' })
  }

  let event
  try {
    const stripe = new Stripe(stripeSecret)
    event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], webhookSecret)
  } catch (error) {
    console.error('Stripe webhook signature error:', error.message)
    return res.status(400).send(`Webhook Error: ${error.message}`)
  }

  const client = await pool.connect()
  try {
    const alreadyProcessed = await client.query(
      'SELECT 1 FROM stripe_webhook_events WHERE stripe_event_id = $1', [event.id]
    )
    if (alreadyProcessed.rows.length > 0) return res.json({ received: true, duplicate: true })

    await client.query('BEGIN')
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      const session = event.data.object
      if (event.type === 'checkout.session.completed' && session.payment_status !== 'paid') {
        await client.query(
          `INSERT INTO stripe_webhook_events (stripe_event_id, event_type) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [event.id, event.type]
        )
        await client.query('COMMIT')
        return res.json({ received: true })
      }
      const paymentIntentId = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id
      const update = await client.query(
        `UPDATE payments
         SET status = 'paid', stripe_payment_intent_id = COALESCE($1, stripe_payment_intent_id),
             paid_at = COALESCE(paid_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP
         WHERE stripe_checkout_session_id = $2
         RETURNING invoice_id`,
        [paymentIntentId || null, session.id]
      )
      if (update.rows[0]) {
        await client.query("UPDATE invoices SET status = 'paid', paid_at = COALESCE(paid_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP WHERE id = $1", [update.rows[0].invoice_id])
      }
    } else if (event.type === 'checkout.session.expired' || event.type === 'checkout.session.async_payment_failed' || event.type === 'payment_intent.payment_failed') {
      const object = event.data.object
      if (event.type === 'checkout.session.expired' || event.type === 'checkout.session.async_payment_failed') {
        await client.query("UPDATE payments SET status = 'failed', updated_at = CURRENT_TIMESTAMP WHERE stripe_checkout_session_id = $1 AND status <> 'paid'", [object.id])
      } else {
        await client.query("UPDATE payments SET status = 'failed', updated_at = CURRENT_TIMESTAMP WHERE stripe_payment_intent_id = $1 AND status <> 'paid'", [object.id])
      }
    } else if (event.type === 'charge.refunded') {
      const charge = event.data.object
      const paymentIntentId = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id
      if (paymentIntentId) {
        const update = await client.query(
          `UPDATE payments SET status = CASE WHEN $1 >= amount_cents THEN 'refunded' ELSE 'partially_refunded' END,
             refunded_cents = $1, updated_at = CURRENT_TIMESTAMP
           WHERE stripe_payment_intent_id = $2 RETURNING invoice_id, status`,
          [charge.amount_refunded, paymentIntentId]
        )
        if (update.rows[0] && update.rows[0].status === 'refunded') {
          await client.query("UPDATE invoices SET status = 'refunded', updated_at = CURRENT_TIMESTAMP WHERE id = $1", [update.rows[0].invoice_id])
        }
      }
    }
    await client.query(
      `INSERT INTO stripe_webhook_events (stripe_event_id, event_type)
       VALUES ($1, $2) ON CONFLICT (stripe_event_id) DO NOTHING`,
      [event.id, event.type]
    )
    await client.query('COMMIT')
    return res.json({ received: true })
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error('Stripe webhook processing error:', error.message)
    return res.status(500).json({ success: false, message: 'Webhook processing failed.' })
  } finally {
    client.release()
  }
})

app.use(express.json({ limit: '7mb' }))

// Customer profile image storage. Only generated filenames are exposed.
const profilePictureDirectory = path.join(__dirname, 'uploads', 'profile-pictures')
fs.mkdirSync(profilePictureDirectory, { recursive: true })
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), {
  dotfiles: 'deny',
  index: false,
  maxAge: '1d',
}))

const MAX_PROFILE_PICTURE_BYTES = 5 * 1024 * 1024
const PROFILE_PICTURE_MIME_TYPES = {
  'image/jpeg': { extension: '.jpg', matches: (buffer) => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff },
  'image/png': { extension: '.png', matches: (buffer) => buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/webp': { extension: '.webp', matches: (buffer) => buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP' },
}

function removeStoredProfilePicture(pictureUrl) {
  if (typeof pictureUrl !== 'string') return
  const prefix = '/uploads/profile-pictures/'
  if (!pictureUrl.startsWith(prefix)) return

  const filename = path.basename(pictureUrl)
  if (!filename || filename !== pictureUrl.slice(prefix.length)) return

  const filePath = path.resolve(profilePictureDirectory, filename)
  if (path.dirname(filePath) !== path.resolve(profilePictureDirectory)) return

  fs.unlink(filePath, (error) => {
    if (error && error.code !== 'ENOENT') {
      console.error('Remove profile picture error:', error.message)
    }
  })
}

// Validate JWT secret
if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is missing from .env')
  process.exit(1)
}

// PostgreSQL connection
const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      // Hosted PostgreSQL providers such as Neon require TLS.
      ssl: process.env.NODE_ENV === 'production'
        ? { rejectUnauthorized: false }
        : undefined,
    })
  : new Pool({
      user: process.env.DB_USER,
      host: process.env.DB_HOST,
      database: process.env.DB_NAME,
      password: process.env.DB_PASSWORD,
      port: Number(process.env.DB_PORT || 5432),
    })

// Check database connection
pool.connect()
  .then((client) => {
    console.log('PostgreSQL database connected successfully!')
    client.release()
  })
  .catch((error) => {
    console.error('Database connection error:', error.message)
  })

// Home route
app.get('/', (req, res) => {
  res.send('Arctic Auto Clinic backend is running!')
})

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    message: 'Arctic Auto Clinic API is working!',
  })
})

// Admin login
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body

    if (
      typeof email !== 'string' ||
      typeof password !== 'string' ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required.',
      })
    }

    const normalizedEmail = email.trim().toLowerCase()

    const result = await pool.query(
      'SELECT id, name, email, password_hash FROM admins WHERE email = $1',
      [normalizedEmail]
    )

    if (result.rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      })
    }

    const admin = result.rows[0]

    const passwordMatch = await bcrypt.compare(
      password,
      admin.password_hash
    )

    if (!passwordMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      })
    }

    const token = jwt.sign(
      {
        id: admin.id,
        email: admin.email,
        role: 'admin',
      },
      process.env.JWT_SECRET,
      {
        expiresIn: '2h',
      }
    )

    return res.json({
      success: true,
      message: 'Login successful!',
      token,
      admin: {
        id: admin.id,
        name: admin.name,
        email: admin.email,
      },
    })
  } catch (error) {
    console.error('Admin login error:', error.message)

    return res.status(500).json({
      success: false,
      message: 'Unable to log in. Please try again.',
    })
  }
})

// ==================================================
// SERVICE MANAGEMENT APIs
// ==================================================

// GET all services (Public API)
app.get('/api/services', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT * FROM services
       WHERE is_active = TRUE
       ORDER BY id ASC`
    )

    return res.json({
      success: true,
      services: result.rows,
    })
  } catch (error) {
    console.error('Fetch services error:', error.message)

    return res.status(500).json({
      success: false,
      message: 'Unable to retrieve services.',
    })
  }
})

// GET single service (Public API)
app.get('/api/services/:id', async (req, res) => {
  try {
    const id = Number(req.params.id)

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Invalid service ID.',
      })
    }

    const result = await pool.query(
      'SELECT * FROM services WHERE id = $1 AND is_active = TRUE',
      [id]
    )

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Service not found.',
      })
    }

    return res.json({
      success: true,
      service: result.rows[0],
    })
  } catch (error) {
    console.error('Fetch service error:', error.message)

    return res.status(500).json({
      success: false,
      message: 'Unable to retrieve service.',
    })
  }
})

// POST create service (Admin only)
app.post('/api/services', authenticateAdmin, async (req, res) => {
  try {
    const { name, description, price, duration_minutes } = req.body

    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof description !== 'string' ||
      !description.trim() ||
      price === undefined ||
      !Number.isFinite(Number(price)) ||
      Number(price) < 0 ||
      !Number.isInteger(Number(duration_minutes)) ||
      Number(duration_minutes) <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: 'Please provide valid service details.',
      })
    }

    const result = await pool.query(
      `INSERT INTO services (name, description, price, duration_minutes)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [
        name.trim(),
        description.trim(),
        Number(price),
        Number(duration_minutes),
      ]
    )

    return res.status(201).json({
      success: true,
      message: 'Service created successfully!',
      service: result.rows[0],
    })
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({
        success: false,
        message: 'A service with this name already exists.',
      })
    }

    console.error('Create service error:', error.message)

    return res.status(500).json({
      success: false,
      message: 'Unable to create service.',
    })
  }
})

// PUT update service (Admin only)
app.put('/api/services/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id)
    const { name, description, price, duration_minutes } = req.body

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Invalid service ID.',
      })
    }

    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof description !== 'string' ||
      !description.trim() ||
      price === undefined ||
      !Number.isFinite(Number(price)) ||
      Number(price) < 0 ||
      !Number.isInteger(Number(duration_minutes)) ||
      Number(duration_minutes) <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: 'Please provide valid service details.',
      })
    }

    const result = await pool.query(
      `UPDATE services
       SET name = $1,
           description = $2,
           price = $3,
           duration_minutes = $4,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $5
       RETURNING *`,
      [
        name.trim(),
        description.trim(),
        Number(price),
        Number(duration_minutes),
        id,
      ]
    )

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Service not found.',
      })
    }

    return res.json({
      success: true,
      message: 'Service updated successfully!',
      service: result.rows[0],
    })
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({
        success: false,
        message: 'A service with this name already exists.',
      })
    }

    console.error('Update service error:', error.message)

    return res.status(500).json({
      success: false,
      message: 'Unable to update service.',
    })
  }
})

// DELETE service (Admin only)
// Soft delete: service remains in database but becomes inactive.
app.delete('/api/services/:id', authenticateAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id)

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Invalid service ID.',
      })
    }

    const result = await pool.query(
      `UPDATE services
       SET is_active = FALSE,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND is_active = TRUE
       RETURNING *`,
      [id]
    )

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Active service not found.',
      })
    }

    return res.json({
      success: true,
      message: 'Service deleted successfully!',
      service: result.rows[0],
    })
  } catch (error) {
    console.error('Delete service error:', error.message)

    return res.status(500).json({
      success: false,
      message: 'Unable to delete service.',
    })
  }
})

// ==================================================
// GARAGE SCHEDULE CONFIGURATION
// ==================================================
// Times use the garage's local clock (24-hour format).
const GARAGE_SCHEDULE = {
  0: null, // Sunday: closed
  1: { open: '09:00', close: '17:00' },
  2: { open: '09:00', close: '17:00' },
  3: { open: '09:00', close: '17:00' },
  4: { open: '09:00', close: '17:00' },
  5: { open: '09:00', close: '17:00' },
  6: { open: '10:00', close: '14:00' },
}

const SLOT_INTERVAL_MINUTES = 30

function parseDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null
  }

  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null
  }

  return date
}

function parseTimeToMinutes(value) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    return null
  }

  const [hours, minutes] = value.split(':').map(Number)
  return hours * 60 + minutes
}

function formatMinutesAsTime(value) {
  const hours = Math.floor(value / 60).toString().padStart(2, '0')
  const minutes = (value % 60).toString().padStart(2, '0')
  return `${hours}:${minutes}`
}

function getScheduleForDate(date) {
  return GARAGE_SCHEDULE[date.getUTCDay()]
}

function hasTimeConflict(startMinutes, durationMinutes, existingBookings) {
  const endMinutes = startMinutes + durationMinutes

  return existingBookings.some((booking) => {
    const existingStart = parseTimeToMinutes(String(booking.preferred_time).slice(0, 5))
    if (existingStart === null) return false

    const existingEnd = existingStart + Number(booking.duration_minutes || 60)
    return startMinutes < existingEnd && endMinutes > existingStart
  })
}

async function getBusyBookings(client, date, excludeBookingId = null) {
  const result = await client.query(
    `SELECT b.id, b.preferred_time,
            COALESCE(s.duration_minutes, 60) AS duration_minutes
     FROM bookings b
     LEFT JOIN services s ON s.id = b.service_id
     WHERE b.preferred_date = $1::date
       AND b.preferred_time IS NOT NULL
       AND b.status IN ('pending', 'approved', 'in_progress')
       AND ($2::integer IS NULL OR b.id <> $2)`,
    [date, excludeBookingId]
  )

  return result.rows
}

function buildAvailableSlots(schedule, serviceDuration, busyBookings) {
  const openingMinutes = parseTimeToMinutes(schedule.open)
  const closingMinutes = parseTimeToMinutes(schedule.close)
  const slots = []

  for (
    let start = openingMinutes;
    start + serviceDuration <= closingMinutes;
    start += SLOT_INTERVAL_MINUTES
  ) {
    if (!hasTimeConflict(start, serviceDuration, busyBookings)) {
      slots.push({
        startTime: formatMinutesAsTime(start),
        endTime: formatMinutesAsTime(start + serviceDuration),
      })
    }
  }

  return slots
}

// ==================================================
// BOOKING APIs
// ==================================================

// Get available appointment slots for a date and service (Public API)
app.get('/api/availability', async (req, res) => {
  try {
    const { date: requestedDate, serviceId } = req.query
    const date = parseDateOnly(requestedDate)
    const parsedServiceId = Number(serviceId)

    if (!date) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid date in YYYY-MM-DD format.',
      })
    }

    if (!Number.isInteger(parsedServiceId) || parsedServiceId <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid service ID.',
      })
    }

    const serviceResult = await pool.query(
      `SELECT id, name, price, duration_minutes
       FROM services
       WHERE id = $1 AND is_active = TRUE`,
      [parsedServiceId]
    )

    if (serviceResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'The selected service is unavailable. Please choose another service.',
      })
    }

    const todayResult = await pool.query('SELECT CURRENT_DATE::text AS today')
    if (requestedDate < todayResult.rows[0].today) {
      return res.status(400).json({
        success: false,
        message: 'Appointments cannot be scheduled in the past.',
      })
    }

    const schedule = getScheduleForDate(date)
    if (!schedule) {
      return res.json({
        success: true,
        date: requestedDate,
        isOpen: false,
        openingTime: null,
        closingTime: null,
        service: serviceResult.rows[0],
        slotIntervalMinutes: SLOT_INTERVAL_MINUTES,
        availableSlots: [],
        message: 'The garage is closed on Sundays.',
      })
    }

    const busyBookings = await getBusyBookings(pool, requestedDate)
    const service = serviceResult.rows[0]
    const availableSlots = buildAvailableSlots(
      schedule,
      Number(service.duration_minutes),
      busyBookings
    )

    return res.json({
      success: true,
      date: requestedDate,
      isOpen: true,
      openingTime: schedule.open,
      closingTime: schedule.close,
      service,
      slotIntervalMinutes: SLOT_INTERVAL_MINUTES,
      availableSlots,
    })
  } catch (error) {
    console.error('Fetch availability error:', error.message)

    return res.status(500).json({
      success: false,
      message: 'Unable to retrieve appointment availability.',
    })
  }
})

// Create a new booking (Public API)
app.post('/api/bookings', async (req, res) => {
  const client = await pool.connect()

  try {
    const {
      customerName,
      email,
      phone,
      registration,
      serviceId,
      date,
      time,
      message,
    } = req.body

    // If a customer token is supplied, derive the booking owner from the
    // verified JWT and active customer record. Never trust a client-supplied ID.
    let authenticatedCustomer = null
    const authorization = req.headers.authorization
    if (authorization) {
      if (!authorization.startsWith('Bearer ')) {
        return res.status(401).json({ success: false, message: 'Invalid customer authorization header.' })
      }
      try {
        const decoded = jwt.verify(authorization.slice(7), process.env.JWT_SECRET)
        if (decoded.role !== 'customer' || !Number.isInteger(decoded.id)) {
          return res.status(403).json({ success: false, message: 'A customer account is required to create an authenticated booking.' })
        }
        const customerResult = await client.query(
          'SELECT id, name, email, phone FROM customers WHERE id = $1 AND is_active = TRUE',
          [decoded.id]
        )
        if (customerResult.rows.length === 0) {
          return res.status(401).json({ success: false, message: 'Customer account is unavailable. Please log in again.' })
        }
        authenticatedCustomer = customerResult.rows[0]
      } catch (tokenError) {
        return res.status(401).json({ success: false, message: 'Invalid or expired customer token. Please log in again.' })
      }
    }

    const requiredFields = [customerName, email, phone, registration, date, time]
    if (
      requiredFields.some((value) => typeof value !== 'string' || !value.trim()) ||
      serviceId === undefined ||
      serviceId === null ||
      serviceId === ''
    ) {
      return res.status(400).json({
        success: false,
        message: 'Please provide all required booking details, including service, date, and time.',
      })
    }

    const parsedServiceId = Number(serviceId)
    const requestedTime = time.trim()
    const startMinutes = parseTimeToMinutes(requestedTime)
    const parsedDate = parseDateOnly(date.trim())

    if (!Number.isInteger(parsedServiceId) || parsedServiceId <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Please select a valid service.',
      })
    }

    if (!parsedDate || startMinutes === null) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid appointment date and time.',
      })
    }

    const todayResult = await client.query('SELECT CURRENT_DATE::text AS today')
    if (date.trim() < todayResult.rows[0].today) {
      return res.status(400).json({
        success: false,
        message: 'Appointments cannot be scheduled in the past.',
      })
    }

    const schedule = getScheduleForDate(parsedDate)
    if (!schedule) {
      return res.status(400).json({
        success: false,
        message: 'The garage is closed on Sundays.',
      })
    }

    await client.query('BEGIN')

    // Serialize booking attempts for the same date to prevent double booking.
    await client.query(
      'SELECT pg_advisory_xact_lock(hashtext($1)::bigint)',
      [date.trim()]
    )

    const serviceResult = await client.query(
      `SELECT id, name, price, duration_minutes
       FROM services
       WHERE id = $1 AND is_active = TRUE`,
      [parsedServiceId]
    )

    if (serviceResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({
        success: false,
        message: 'The selected service is unavailable. Please choose another service.',
      })
    }

    const selectedService = serviceResult.rows[0]
    const durationMinutes = Number(selectedService.duration_minutes)
    const openingMinutes = parseTimeToMinutes(schedule.open)
    const closingMinutes = parseTimeToMinutes(schedule.close)

    if (
      startMinutes < openingMinutes ||
      startMinutes + durationMinutes > closingMinutes ||
      (startMinutes - openingMinutes) % SLOT_INTERVAL_MINUTES !== 0
    ) {
      await client.query('ROLLBACK')
      return res.status(400).json({
        success: false,
        message: 'The selected time is outside the garage schedule or is not a valid appointment slot.',
      })
    }

    const busyBookings = await getBusyBookings(client, date.trim())
    if (hasTimeConflict(startMinutes, durationMinutes, busyBookings)) {
      await client.query('ROLLBACK')
      return res.status(409).json({
        success: false,
        message: 'This appointment time is no longer available. Please choose another time.',
      })
    }

    const result = await client.query(
      `INSERT INTO bookings (
        customer_name,
        email,
        phone,
        registration,
        service,
        service_id,
        preferred_date,
        preferred_time,
        message,
        customer_id
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *`,
      [
        authenticatedCustomer ? authenticatedCustomer.name : customerName.trim(),
        authenticatedCustomer ? authenticatedCustomer.email : email.trim().toLowerCase(),
        authenticatedCustomer ? authenticatedCustomer.phone : phone.trim(),
        registration.trim().toUpperCase(),
        selectedService.name,
        selectedService.id,
        date.trim(),
        requestedTime,
        typeof message === 'string' && message.trim() ? message.trim() : null,
        authenticatedCustomer ? authenticatedCustomer.id : null,
      ]
    )

    await client.query('COMMIT')

    const booking = {
      ...result.rows[0],
      service_name: selectedService.name,
      service_price: selectedService.price,
      service_duration_minutes: durationMinutes,
    }

    console.log('New booking saved:', booking)

    return res.status(201).json({
      success: true,
      message: 'Booking request saved successfully!',
      booking,
    })
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error('Booking error:', error.message)

    return res.status(500).json({
      success: false,
      message: 'Unable to save booking. Please try again.',
    })
  } finally {
    client.release()
  }
})


// ==================================================
// CUSTOMER BOOKING HISTORY & MANAGEMENT APIs
// ==================================================

// List bookings belonging to the authenticated customer.
app.get('/api/customers/me/bookings', authenticateCustomer, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT b.id, b.customer_id, b.customer_name, b.email, b.phone,
              b.registration, b.service, b.service_id, b.preferred_date,
              b.preferred_time, b.message, b.status, b.created_at,
              COALESCE(s.name, b.service) AS service_name,
              s.price AS service_price,
              s.duration_minutes AS service_duration_minutes
       FROM bookings b
       LEFT JOIN services s ON s.id = b.service_id
       WHERE b.customer_id = $1
       ORDER BY b.created_at DESC, b.id DESC`,
      [req.customer.id]
    )
    return res.json({ success: true, bookings: result.rows })
  } catch (error) {
    console.error('Fetch customer bookings error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to retrieve your bookings.' })
  }
})

// Get one booking owned by the authenticated customer.
app.get('/api/customers/me/bookings/:id', authenticateCustomer, async (req, res) => {
  try {
    const bookingId = Number(req.params.id)
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid booking ID.' })
    }
    const result = await pool.query(
      `SELECT b.id, b.customer_id, b.customer_name, b.email, b.phone,
              b.registration, b.service, b.service_id, b.preferred_date,
              b.preferred_time, b.message, b.status, b.created_at,
              COALESCE(s.name, b.service) AS service_name,
              s.price AS service_price,
              s.duration_minutes AS service_duration_minutes
       FROM bookings b
       LEFT JOIN services s ON s.id = b.service_id
       WHERE b.id = $1 AND b.customer_id = $2`,
      [bookingId, req.customer.id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Booking not found.' })
    }
    return res.json({ success: true, booking: result.rows[0] })
  } catch (error) {
    console.error('Fetch customer booking error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to retrieve this booking.' })
  }
})

// Customer cancellation is allowed only while pending or approved.
app.patch('/api/customers/me/bookings/:id/cancel', authenticateCustomer, async (req, res) => {
  const client = await pool.connect()
  try {
    const bookingId = Number(req.params.id)
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid booking ID.' })
    }
    await client.query('BEGIN')
    const current = await client.query(
      'SELECT id, status FROM bookings WHERE id = $1 AND customer_id = $2 FOR UPDATE',
      [bookingId, req.customer.id]
    )
    if (current.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ success: false, message: 'Booking not found.' })
    }
    if (!['pending', 'approved'].includes(current.rows[0].status)) {
      await client.query('ROLLBACK')
      return res.status(409).json({ success: false, message: 'Only pending or approved bookings can be cancelled by the customer.' })
    }
    const updated = await client.query(
      `UPDATE bookings SET status = 'cancelled' WHERE id = $1 RETURNING *`,
      [bookingId]
    )
    await client.query(
      `INSERT INTO booking_status_history (booking_id, previous_status, new_status, note)
       VALUES ($1, $2, 'cancelled', 'Cancelled by customer')`,
      [bookingId, current.rows[0].status]
    )
    await client.query('COMMIT')
    return res.json({ success: true, message: 'Booking cancelled successfully.', booking: updated.rows[0] })
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error('Cancel customer booking error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to cancel this booking.' })
  } finally {
    client.release()
  }
})

// Customer rescheduling uses the same garage schedule and availability rules as admin rescheduling.
app.patch('/api/customers/me/bookings/:id/reschedule', authenticateCustomer, async (req, res) => {
  const client = await pool.connect()
  try {
    const bookingId = Number(req.params.id)
    const { date, time } = req.body
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid booking ID.' })
    }
    if (typeof date !== 'string' || typeof time !== 'string') {
      return res.status(400).json({ success: false, message: 'A valid appointment date and time are required.' })
    }
    const parsedDate = parseDateOnly(date)
    const startMinutes = parseTimeToMinutes(time)
    if (!parsedDate || startMinutes === null) {
      return res.status(400).json({ success: false, message: 'A valid appointment date and time are required.' })
    }
    await client.query('BEGIN')
    const currentResult = await client.query(
      `SELECT * FROM bookings WHERE id = $1 AND customer_id = $2 FOR UPDATE`,
      [bookingId, req.customer.id]
    )
    if (currentResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ success: false, message: 'Booking not found.' })
    }
    const current = currentResult.rows[0]
    if (!['pending', 'approved'].includes(current.status)) {
      await client.query('ROLLBACK')
      return res.status(409).json({ success: false, message: 'Only pending or approved bookings can be rescheduled.' })
    }
    const todayResult = await client.query('SELECT CURRENT_DATE::text AS today')
    if (date < todayResult.rows[0].today) {
      await client.query('ROLLBACK')
      return res.status(400).json({ success: false, message: 'Appointments cannot be scheduled in the past.' })
    }
    const schedule = getScheduleForDate(parsedDate)
    if (!schedule) {
      await client.query('ROLLBACK')
      return res.status(400).json({ success: false, message: 'The garage is closed on Sundays.' })
    }
    const serviceResult = await client.query(
      `SELECT COALESCE(s.duration_minutes, 60) AS duration_minutes
       FROM bookings b LEFT JOIN services s ON s.id = b.service_id
       WHERE b.id = $1`,
      [bookingId]
    )
    const duration = Number(serviceResult.rows[0].duration_minutes)
    const open = parseTimeToMinutes(schedule.open)
    const close = parseTimeToMinutes(schedule.close)
    if (startMinutes < open || startMinutes + duration > close || (startMinutes - open) % SLOT_INTERVAL_MINUTES !== 0) {
      await client.query('ROLLBACK')
      return res.status(400).json({ success: false, message: 'The selected time is outside the garage schedule or is not a valid appointment slot.' })
    }
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1)::bigint)', [date])
    const busy = await getBusyBookings(client, date, bookingId)
    if (hasTimeConflict(startMinutes, duration, busy)) {
      await client.query('ROLLBACK')
      return res.status(409).json({ success: false, message: 'This appointment time is no longer available. Please choose another time.' })
    }
    const updated = await client.query(
      `UPDATE bookings SET preferred_date = $1, preferred_time = $2 WHERE id = $3 RETURNING *`,
      [date, time, bookingId]
    )
    await client.query('COMMIT')
    return res.json({ success: true, message: 'Booking rescheduled successfully.', booking: updated.rows[0] })
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error('Reschedule customer booking error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to reschedule this booking.' })
  } finally {
    client.release()
  }
})

// Get all bookings (Protected API)
app.get('/api/bookings', authenticateAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT b.*, COALESCE(s.name, b.service) AS service_name,
              s.price AS service_price,
              s.duration_minutes AS service_duration_minutes
       FROM bookings b
       LEFT JOIN services s ON s.id = b.service_id
       ORDER BY b.created_at DESC`,
    )

    return res.json({
      success: true,
      bookings: result.rows,
    })
  } catch (error) {
    console.error('Fetch bookings error:', error.message)

    return res.status(500).json({
      success: false,
      message: 'Unable to retrieve bookings.',
    })
  }
})

// Valid booking status transitions. Terminal statuses cannot be reopened.
const BOOKING_STATUS_TRANSITIONS = {
  pending: ['approved', 'rejected', 'cancelled'],
  approved: ['in_progress', 'cancelled'],
  in_progress: ['completed'],
  completed: [],
  rejected: [],
  cancelled: [],
}

// Get the status history for one booking (Admin only)
app.get('/api/bookings/:id/history', authenticateAdmin, async (req, res) => {
  try {
    const bookingId = Number(req.params.id)
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid booking ID.' })
    }

    const bookingResult = await pool.query(
      'SELECT id FROM bookings WHERE id = $1',
      [bookingId]
    )
    if (bookingResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Booking not found.' })
    }

    const historyResult = await pool.query(
      `SELECT h.id, h.booking_id, h.previous_status, h.new_status,
              h.note, h.changed_at, a.name AS changed_by
       FROM booking_status_history h
       LEFT JOIN admins a ON a.id = h.changed_by_admin_id
       WHERE h.booking_id = $1
       ORDER BY h.changed_at ASC, h.id ASC`,
      [bookingId]
    )

    return res.json({ success: true, history: historyResult.rows })
  } catch (error) {
    console.error('Fetch booking history error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to retrieve booking history.' })
  }
})

// Update booking details or reschedule it (Admin only)
app.patch('/api/bookings/:id', authenticateAdmin, async (req, res) => {
  const client = await pool.connect()

  try {
    const bookingId = Number(req.params.id)
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid booking ID.' })
    }

    const allowedFields = [
      'customerName', 'email', 'phone', 'registration', 'serviceId',
      'date', 'time', 'message',
    ]
    const suppliedFields = allowedFields.filter((field) =>
      Object.prototype.hasOwnProperty.call(req.body, field)
    )
    if (suppliedFields.length === 0) {
      return res.status(400).json({ success: false, message: 'Provide at least one booking field to update.' })
    }

    await client.query('BEGIN')
    const currentResult = await client.query(
      'SELECT * FROM bookings WHERE id = $1 FOR UPDATE',
      [bookingId]
    )
    if (currentResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ success: false, message: 'Booking not found.' })
    }
    const current = currentResult.rows[0]

    const customerName = req.body.customerName === undefined ? current.customer_name : req.body.customerName
    const email = req.body.email === undefined ? current.email : req.body.email
    const phone = req.body.phone === undefined ? current.phone : req.body.phone
    const registration = req.body.registration === undefined ? current.registration : req.body.registration
    const message = req.body.message === undefined ? current.message : req.body.message

    if (
      typeof customerName !== 'string' || !customerName.trim() || customerName.trim().length > 150 ||
      typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || email.trim().length > 150 ||
      typeof phone !== 'string' || !phone.trim() || phone.trim().length > 30 ||
      typeof registration !== 'string' || !registration.trim() || registration.trim().length > 30 ||
      (message !== null && message !== undefined && typeof message !== 'string')
    ) {
      await client.query('ROLLBACK')
      return res.status(400).json({ success: false, message: 'Please provide valid customer and vehicle details.' })
    }

    const scheduleChanged = ['serviceId', 'date', 'time'].some((field) =>
      Object.prototype.hasOwnProperty.call(req.body, field)
    )

    let serviceId = current.service_id
    let serviceName = current.service
    let preferredDate = current.preferred_date
    let preferredTime = current.preferred_time

    if (scheduleChanged) {
      if (['completed', 'rejected', 'cancelled'].includes(current.status)) {
        await client.query('ROLLBACK')
        return res.status(409).json({
          success: false,
          message: `A ${current.status} booking cannot be rescheduled.`,
        })
      }

      if (req.body.serviceId !== undefined) {
        serviceId = Number(req.body.serviceId)
      }
      if (!Number.isInteger(Number(serviceId)) || Number(serviceId) <= 0) {
        await client.query('ROLLBACK')
        return res.status(400).json({ success: false, message: 'A valid active service is required to reschedule this booking.' })
      }

      const serviceResult = await client.query(
        'SELECT id, name, duration_minutes FROM services WHERE id = $1 AND is_active = TRUE',
        [Number(serviceId)]
      )
      if (serviceResult.rows.length === 0) {
        await client.query('ROLLBACK')
        return res.status(400).json({ success: false, message: 'The selected service is unavailable.' })
      }
      serviceId = serviceResult.rows[0].id
      serviceName = serviceResult.rows[0].name

      const dateValue = req.body.date === undefined
        ? String(current.preferred_date).slice(0, 10)
        : req.body.date
      const timeValue = req.body.time === undefined
        ? (current.preferred_time ? String(current.preferred_time).slice(0, 5) : null)
        : req.body.time
      const parsedDate = parseDateOnly(dateValue)
      const startMinutes = parseTimeToMinutes(timeValue)

      if (!parsedDate || startMinutes === null) {
        await client.query('ROLLBACK')
        return res.status(400).json({ success: false, message: 'A valid appointment date and time are required to reschedule.' })
      }

      const todayResult = await client.query('SELECT CURRENT_DATE::text AS today')
      if (dateValue < todayResult.rows[0].today) {
        await client.query('ROLLBACK')
        return res.status(400).json({ success: false, message: 'Appointments cannot be scheduled in the past.' })
      }

      const schedule = getScheduleForDate(parsedDate)
      if (!schedule) {
        await client.query('ROLLBACK')
        return res.status(400).json({ success: false, message: 'The garage is closed on Sundays.' })
      }

      const durationMinutes = Number(serviceResult.rows[0].duration_minutes)
      const openingMinutes = parseTimeToMinutes(schedule.open)
      const closingMinutes = parseTimeToMinutes(schedule.close)
      if (
        startMinutes < openingMinutes ||
        startMinutes + durationMinutes > closingMinutes ||
        (startMinutes - openingMinutes) % SLOT_INTERVAL_MINUTES !== 0
      ) {
        await client.query('ROLLBACK')
        return res.status(400).json({ success: false, message: 'The selected time is outside the garage schedule or is not a valid appointment slot.' })
      }

      const dateStrings = [String(current.preferred_date).slice(0, 10), dateValue]
        .filter(Boolean)
        .filter((value, index, values) => values.indexOf(value) === index)
        .sort()
      for (const dateToLock of dateStrings) {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1)::bigint)', [dateToLock])
      }

      const busyBookings = await getBusyBookings(client, dateValue, bookingId)
      if (hasTimeConflict(startMinutes, durationMinutes, busyBookings)) {
        await client.query('ROLLBACK')
        return res.status(409).json({ success: false, message: 'This appointment time is no longer available. Please choose another time.' })
      }

      preferredDate = dateValue
      preferredTime = timeValue
    }

    const updateResult = await client.query(
      `UPDATE bookings
       SET customer_name = $1,
           email = $2,
           phone = $3,
           registration = $4,
           message = $5,
           service = $6,
           service_id = $7,
           preferred_date = $8,
           preferred_time = $9
       WHERE id = $10
       RETURNING *`,
      [
        customerName.trim(), email.trim().toLowerCase(), phone.trim(),
        registration.trim().toUpperCase(),
        typeof message === 'string' && message.trim() ? message.trim() : null,
        serviceName, serviceId, preferredDate, preferredTime, bookingId,
      ]
    )

    await client.query('COMMIT')
    return res.json({ success: true, message: 'Booking updated successfully.', booking: updateResult.rows[0] })
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error('Update booking error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to update booking.' })
  } finally {
    client.release()
  }
})

// Update booking status and record an audit entry (Admin only)
app.patch('/api/bookings/:id/status', authenticateAdmin, async (req, res) => {
  const client = await pool.connect()

  try {
    const bookingId = Number(req.params.id)
    const { status, note } = req.body

    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid booking ID.' })
    }
    if (!Object.prototype.hasOwnProperty.call(BOOKING_STATUS_TRANSITIONS, status)) {
      return res.status(400).json({ success: false, message: 'Invalid booking status.' })
    }
    if (note !== undefined && (typeof note !== 'string' || note.length > 1000)) {
      return res.status(400).json({ success: false, message: 'Status note must be text with at most 1000 characters.' })
    }

    await client.query('BEGIN')
    const currentResult = await client.query(
      'SELECT * FROM bookings WHERE id = $1 FOR UPDATE',
      [bookingId]
    )
    if (currentResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ success: false, message: 'Booking not found.' })
    }

    const currentStatus = currentResult.rows[0].status
    const allowedNextStatuses = BOOKING_STATUS_TRANSITIONS[currentStatus] || []
    if (!allowedNextStatuses.includes(status)) {
      await client.query('ROLLBACK')
      return res.status(409).json({
        success: false,
        message: `Booking cannot move from ${currentStatus} to ${status}.`,
      })
    }

    const updateResult = await client.query(
      `UPDATE bookings SET status = $1 WHERE id = $2 RETURNING *`,
      [status, bookingId]
    )
    await client.query(
      `INSERT INTO booking_status_history
         (booking_id, previous_status, new_status, changed_by_admin_id, note)
       VALUES ($1, $2, $3, $4, $5)`,
      [bookingId, currentStatus, status, req.admin.id, note && note.trim() ? note.trim() : null]
    )
    await client.query('COMMIT')

    return res.json({
      success: true,
      message: `Booking status updated to ${status}.`,
      booking: updateResult.rows[0],
    })
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error('Update booking status error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to update booking status.' })
  } finally {
    client.release()
  }
})


// ==================================================
// CUSTOMER AUTHENTICATION & PROFILE APIs
// ==================================================

// Customer self-registration
app.post('/api/customers/register', async (req, res) => {
  try {
    const { name, email, phone, password } = req.body
    if (
      typeof name !== 'string' || !name.trim() || name.trim().length > 150 ||
      typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || email.trim().length > 150 ||
      typeof phone !== 'string' || !phone.trim() || phone.trim().length > 30 ||
      typeof password !== 'string' || password.length < 8 || password.length > 128
    ) {
      return res.status(400).json({
        success: false,
        message: 'Provide a valid name, email, phone number and password (at least 8 characters).',
      })
    }

    const normalizedEmail = email.trim().toLowerCase()
    const passwordHash = await bcrypt.hash(password, 12)
    const result = await pool.query(
      `INSERT INTO customers (name, email, phone, password_hash)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, email, phone, profile_picture_url, created_at`,
      [name.trim(), normalizedEmail, phone.trim(), passwordHash]
    )
    const customer = result.rows[0]
    const token = jwt.sign(
      { id: customer.id, email: customer.email, role: 'customer' },
      process.env.JWT_SECRET,
      { expiresIn: '2h' }
    )

    return res.status(201).json({
      success: true,
      message: 'Customer account created successfully.',
      token,
      customer,
    })
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ success: false, message: 'An account with this email already exists.' })
    }
    console.error('Customer registration error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to create customer account.' })
  }
})

// Customer login
app.post('/api/customers/login', async (req, res) => {
  try {
    const { email, password } = req.body
    if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' })
    }

    const result = await pool.query(
      `SELECT id, name, email, phone, password_hash, profile_picture_url, is_active, created_at
       FROM customers WHERE email = $1`,
      [email.trim().toLowerCase()]
    )
    if (result.rows.length === 0 || !result.rows[0].is_active) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' })
    }

    const customer = result.rows[0]
    const passwordMatch = await bcrypt.compare(password, customer.password_hash)
    if (!passwordMatch) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' })
    }

    const token = jwt.sign(
      { id: customer.id, email: customer.email, role: 'customer' },
      process.env.JWT_SECRET,
      { expiresIn: '2h' }
    )
    delete customer.password_hash
    delete customer.is_active

    return res.json({ success: true, message: 'Login successful.', token, customer })
  } catch (error) {
    console.error('Customer login error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to log in. Please try again.' })
  }
})

// Admin creates a customer account
app.post('/api/admin/customers', authenticateAdmin, async (req, res) => {
  try {
    const { name, email, phone, password } = req.body
    if (
      typeof name !== 'string' || !name.trim() || name.trim().length > 150 ||
      typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || email.trim().length > 150 ||
      typeof phone !== 'string' || !phone.trim() || phone.trim().length > 30 ||
      typeof password !== 'string' || password.length < 8 || password.length > 128
    ) {
      return res.status(400).json({
        success: false,
        message: 'Provide valid customer details and an initial password of at least 8 characters.',
      })
    }

    const passwordHash = await bcrypt.hash(password, 12)
    const result = await pool.query(
      `INSERT INTO customers (name, email, phone, password_hash, created_by_admin_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, email, phone, profile_picture_url, created_at`,
      [name.trim(), email.trim().toLowerCase(), phone.trim(), passwordHash, req.admin.id]
    )

    return res.status(201).json({
      success: true,
      message: 'Customer account created successfully.',
      customer: result.rows[0],
    })
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ success: false, message: 'A customer account with this email already exists.' })
    }
    console.error('Admin customer creation error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to create customer account.' })
  }
})

// Get the authenticated customer's own profile
app.get('/api/customers/me', authenticateCustomer, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, name, email, phone, profile_picture_url, created_at, updated_at
       FROM customers WHERE id = $1 AND is_active = TRUE`,
      [req.customer.id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Customer account not found.' })
    }
    return res.json({ success: true, customer: result.rows[0] })
  } catch (error) {
    console.error('Fetch customer profile error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to retrieve customer profile.' })
  }
})

// Update the authenticated customer's own basic profile
app.patch('/api/customers/me', authenticateCustomer, async (req, res) => {
  try {
    const { name, phone } = req.body
    if (
      (name !== undefined && (typeof name !== 'string' || !name.trim() || name.trim().length > 150)) ||
      (phone !== undefined && (typeof phone !== 'string' || !phone.trim() || phone.trim().length > 30)) ||
      (name === undefined && phone === undefined)
    ) {
      return res.status(400).json({ success: false, message: 'Provide a valid name or phone number to update.' })
    }

    const result = await pool.query(
      `UPDATE customers
       SET name = COALESCE($1, name),
           phone = COALESCE($2, phone),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3 AND is_active = TRUE
       RETURNING id, name, email, phone, profile_picture_url, created_at, updated_at`,
      [name === undefined ? null : name.trim(), phone === undefined ? null : phone.trim(), req.customer.id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Customer account not found.' })
    }
    return res.json({ success: true, message: 'Profile updated successfully.', customer: result.rows[0] })
  } catch (error) {
    console.error('Update customer profile error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to update customer profile.' })
  }
})



// ==================================================
// CUSTOMER VEHICLE MANAGEMENT APIs
// Customers can manage only vehicles belonging to their own account.
// ==================================================

// List the authenticated customer's vehicles.
app.get('/api/customers/me/vehicles', authenticateCustomer, async (req, res) => {
  try {
    const customerResult = await pool.query(
      'SELECT id FROM customers WHERE id = $1 AND is_active = TRUE',
      [req.customer.id]
    )
    if (customerResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Customer account not found.' })
    }

    const result = await pool.query(
      `SELECT id, customer_id, make, model, registration, year, color, nickname,
              created_at, updated_at
       FROM customer_vehicles
       WHERE customer_id = $1
       ORDER BY created_at DESC, id DESC`,
      [req.customer.id]
    )
    return res.json({ success: true, vehicles: result.rows })
  } catch (error) {
    console.error('Fetch customer vehicles error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to retrieve your vehicles.' })
  }
})

// Add a vehicle to the authenticated customer's account.
app.post('/api/customers/me/vehicles', authenticateCustomer, async (req, res) => {
  try {
    const { make, model, registration, year, color, nickname } = req.body || {}
    const currentYear = new Date().getFullYear()
    const parsedYear = year === undefined || year === null || year === '' ? null : Number(year)

    if (
      typeof make !== 'string' || !make.trim() || make.trim().length > 100 ||
      typeof model !== 'string' || !model.trim() || model.trim().length > 100 ||
      typeof registration !== 'string' || !registration.trim() || registration.trim().length > 30 ||
      (parsedYear !== null && (!Number.isInteger(parsedYear) || parsedYear < 1886 || parsedYear > currentYear + 1)) ||
      (color !== undefined && color !== null && (typeof color !== 'string' || color.trim().length > 50)) ||
      (nickname !== undefined && nickname !== null && (typeof nickname !== 'string' || nickname.trim().length > 80))
    ) {
      return res.status(400).json({
        success: false,
        message: 'Provide a valid make, model and registration. Year, color and nickname must also be valid when supplied.',
      })
    }

    const customerResult = await pool.query(
      'SELECT id FROM customers WHERE id = $1 AND is_active = TRUE',
      [req.customer.id]
    )
    if (customerResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Customer account not found.' })
    }

    const result = await pool.query(
      `INSERT INTO customer_vehicles (customer_id, make, model, registration, year, color, nickname)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, customer_id, make, model, registration, year, color, nickname, created_at, updated_at`,
      [
        req.customer.id,
        make.trim(),
        model.trim(),
        registration.trim().toUpperCase(),
        parsedYear,
        typeof color === 'string' && color.trim() ? color.trim() : null,
        typeof nickname === 'string' && nickname.trim() ? nickname.trim() : null,
      ]
    )

    return res.status(201).json({
      success: true,
      message: 'Vehicle added successfully.',
      vehicle: result.rows[0],
    })
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({
        success: false,
        message: 'This registration number is already added to your account.',
      })
    }
    console.error('Add customer vehicle error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to add this vehicle.' })
  }
})

// Get one vehicle belonging to the authenticated customer.
app.get('/api/customers/me/vehicles/:id', authenticateCustomer, async (req, res) => {
  try {
    const vehicleId = Number(req.params.id)
    if (!Number.isInteger(vehicleId) || vehicleId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid vehicle ID.' })
    }

    const result = await pool.query(
      `SELECT id, customer_id, make, model, registration, year, color, nickname,
              created_at, updated_at
       FROM customer_vehicles
       WHERE id = $1 AND customer_id = $2`,
      [vehicleId, req.customer.id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Vehicle not found.' })
    }
    return res.json({ success: true, vehicle: result.rows[0] })
  } catch (error) {
    console.error('Fetch customer vehicle error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to retrieve this vehicle.' })
  }
})

// Update a vehicle belonging to the authenticated customer.
app.patch('/api/customers/me/vehicles/:id', authenticateCustomer, async (req, res) => {
  try {
    const vehicleId = Number(req.params.id)
    if (!Number.isInteger(vehicleId) || vehicleId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid vehicle ID.' })
    }

    const allowedFields = ['make', 'model', 'registration', 'year', 'color', 'nickname']
    const suppliedFields = allowedFields.filter((field =>
      Object.prototype.hasOwnProperty.call(req.body || {}, field)
    ))
    if (suppliedFields.length === 0) {
      return res.status(400).json({ success: false, message: 'Provide at least one vehicle field to update.' })
    }

    const currentResult = await pool.query(
      `SELECT id, customer_id, make, model, registration, year, color, nickname
       FROM customer_vehicles
       WHERE id = $1 AND customer_id = $2`,
      [vehicleId, req.customer.id]
    )
    if (currentResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Vehicle not found.' })
    }

    const current = currentResult.rows[0]
    const updated = {
      make: req.body.make === undefined ? current.make : req.body.make,
      model: req.body.model === undefined ? current.model : req.body.model,
      registration: req.body.registration === undefined ? current.registration : req.body.registration,
      year: req.body.year === undefined ? current.year : (req.body.year === '' || req.body.year === null ? null : Number(req.body.year)),
      color: req.body.color === undefined ? current.color : req.body.color,
      nickname: req.body.nickname === undefined ? current.nickname : req.body.nickname,
    }
    const currentYear = new Date().getFullYear()

    if (
      typeof updated.make !== 'string' || !updated.make.trim() || updated.make.trim().length > 100 ||
      typeof updated.model !== 'string' || !updated.model.trim() || updated.model.trim().length > 100 ||
      typeof updated.registration !== 'string' || !updated.registration.trim() || updated.registration.trim().length > 30 ||
      (updated.year !== null && (!Number.isInteger(updated.year) || updated.year < 1886 || updated.year > currentYear + 1)) ||
      (updated.color !== null && updated.color !== undefined && (typeof updated.color !== 'string' || updated.color.trim().length > 50)) ||
      (updated.nickname !== null && updated.nickname !== undefined && (typeof updated.nickname !== 'string' || updated.nickname.trim().length > 80))
    ) {
      return res.status(400).json({ success: false, message: 'Please provide valid vehicle details.' })
    }

    const result = await pool.query(
      `UPDATE customer_vehicles
       SET make = $1, model = $2, registration = $3, year = $4,
           color = $5, nickname = $6, updated_at = CURRENT_TIMESTAMP
       WHERE id = $7 AND customer_id = $8
       RETURNING id, customer_id, make, model, registration, year, color, nickname, created_at, updated_at`,
      [
        updated.make.trim(),
        updated.model.trim(),
        updated.registration.trim().toUpperCase(),
        updated.year,
        typeof updated.color === 'string' && updated.color.trim() ? updated.color.trim() : null,
        typeof updated.nickname === 'string' && updated.nickname.trim() ? updated.nickname.trim() : null,
        vehicleId,
        req.customer.id,
      ]
    )
    return res.json({ success: true, message: 'Vehicle updated successfully.', vehicle: result.rows[0] })
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ success: false, message: 'This registration number is already added to your account.' })
    }
    console.error('Update customer vehicle error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to update this vehicle.' })
  }
})

// Delete a vehicle belonging to the authenticated customer.
app.delete('/api/customers/me/vehicles/:id', authenticateCustomer, async (req, res) => {
  try {
    const vehicleId = Number(req.params.id)
    if (!Number.isInteger(vehicleId) || vehicleId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid vehicle ID.' })
    }

    const result = await pool.query(
      `DELETE FROM customer_vehicles
       WHERE id = $1 AND customer_id = $2
       RETURNING id, make, model, registration`,
      [vehicleId, req.customer.id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Vehicle not found.' })
    }
    return res.json({
      success: true,
      message: 'Vehicle deleted successfully.',
      vehicle: result.rows[0],
    })
  } catch (error) {
    console.error('Delete customer vehicle error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to delete this vehicle.' })
  }
})


// Upload or replace the authenticated customer's profile picture.
// Request JSON: { "mimeType": "image/jpeg", "imageBase64": "<base64>" }
app.post('/api/customers/me/profile-picture', authenticateCustomer, async (req, res) => {
  let newFilePath = null

  try {
    const { mimeType, imageBase64 } = req.body || {}
    const imageConfig = PROFILE_PICTURE_MIME_TYPES[mimeType]

    if (!imageConfig || typeof imageBase64 !== 'string' || !imageBase64.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Upload a JPEG, PNG or WebP image using mimeType and imageBase64.',
      })
    }

    const normalizedBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '')
    if (
      normalizedBase64.length > Math.ceil(MAX_PROFILE_PICTURE_BYTES * 4 / 3) + 4 ||
      normalizedBase64.length % 4 !== 0 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(normalizedBase64)
    ) {
      return res.status(400).json({ success: false, message: 'Invalid image data.' })
    }

    const imageBuffer = Buffer.from(normalizedBase64, 'base64')
    if (
      imageBuffer.length === 0 ||
      imageBuffer.length > MAX_PROFILE_PICTURE_BYTES ||
      imageBuffer.toString('base64') !== normalizedBase64 ||
      !imageConfig.matches(imageBuffer)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Image must be a valid JPEG, PNG or WebP file no larger than 5 MB.',
      })
    }

    const filename = `${crypto.randomUUID()}${imageConfig.extension}`
    newFilePath = path.join(profilePictureDirectory, filename)
    await fs.promises.writeFile(newFilePath, imageBuffer, { flag: 'wx' })

    const previousResult = await pool.query(
      'SELECT profile_picture_url FROM customers WHERE id = $1 AND is_active = TRUE',
      [req.customer.id]
    )
    if (previousResult.rows.length === 0) {
      await fs.promises.unlink(newFilePath).catch(() => {})
      newFilePath = null
      return res.status(404).json({ success: false, message: 'Customer account not found.' })
    }

    const previousPictureUrl = previousResult.rows[0].profile_picture_url
    const pictureUrl = `/uploads/profile-pictures/${filename}`
    const result = await pool.query(
      `UPDATE customers
       SET profile_picture_url = $1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2 AND is_active = TRUE
       RETURNING id, name, email, phone, profile_picture_url, created_at, updated_at`,
      [pictureUrl, req.customer.id]
    )

    if (result.rows.length === 0) {
      await fs.promises.unlink(newFilePath).catch(() => {})
      newFilePath = null
      return res.status(404).json({ success: false, message: 'Customer account not found.' })
    }

    // Remove the previous locally stored image only after the DB update succeeds.
    if (previousPictureUrl && previousPictureUrl !== pictureUrl) {
      removeStoredProfilePicture(previousPictureUrl)
    }

    return res.json({
      success: true,
      message: 'Profile picture uploaded successfully.',
      customer: result.rows[0],
    })
  } catch (error) {
    if (newFilePath) {
      await fs.promises.unlink(newFilePath).catch(() => {})
    }
    console.error('Upload customer profile picture error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to upload profile picture.' })
  }
})

// Remove the authenticated customer's profile picture.
app.delete('/api/customers/me/profile-picture', authenticateCustomer, async (req, res) => {
  try {
    const previousResult = await pool.query(
      'SELECT profile_picture_url FROM customers WHERE id = $1 AND is_active = TRUE',
      [req.customer.id]
    )
    if (previousResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Customer account not found.' })
    }
    const previousPictureUrl = previousResult.rows[0].profile_picture_url

    const result = await pool.query(
      `UPDATE customers
       SET profile_picture_url = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND is_active = TRUE
       RETURNING id, name, email, phone, profile_picture_url, created_at, updated_at`,
      [req.customer.id]
    )

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Customer account not found.' })
    }

    if (previousPictureUrl) removeStoredProfilePicture(previousPictureUrl)

    return res.json({
      success: true,
      message: 'Profile picture removed successfully.',
      customer: result.rows[0],
    })
  } catch (error) {
    console.error('Remove customer profile picture error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to remove profile picture.' })
  }
})


// ==================================================
// PAYMENT, INVOICE AND REFUND APIs
// ==================================================
function getStripeClient() {
  if (!process.env.STRIPE_SECRET_KEY) return null
  return new Stripe(process.env.STRIPE_SECRET_KEY)
}

// Admin creates an invoice only after the service has been completed.
app.post('/api/admin/bookings/:id/invoice', authenticateAdmin, async (req, res) => {
  const client = await pool.connect()
  try {
    const bookingId = Number(req.params.id)
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid booking ID.' })
    }
    await client.query('BEGIN')
    const bookingResult = await client.query(
      `SELECT b.*, COALESCE(s.price, 0)::numeric(10,2) AS service_price
       FROM bookings b LEFT JOIN services s ON s.id = b.service_id
       WHERE b.id = $1 FOR UPDATE OF b`, [bookingId]
    )
    const booking = bookingResult.rows[0]
    if (!booking) {
      await client.query('ROLLBACK')
      return res.status(404).json({ success: false, message: 'Booking not found.' })
    }
    if (booking.status !== 'completed') {
      await client.query('ROLLBACK')
      return res.status(409).json({ success: false, message: 'An invoice can only be issued after the booking is completed.' })
    }
    if (!booking.customer_id) {
      await client.query('ROLLBACK')
      return res.status(409).json({ success: false, message: 'This booking is not linked to a customer account. Ask the customer to contact the clinic.' })
    }
    const existing = await client.query('SELECT * FROM invoices WHERE booking_id = $1', [bookingId])
    if (existing.rows[0]) {
      await client.query('COMMIT')
      return res.json({ success: true, invoice: existing.rows[0], message: 'Invoice already exists.' })
    }
    const amountCents = Math.round(Number(booking.service_price) * 100)
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
      await client.query('ROLLBACK')
      return res.status(409).json({ success: false, message: 'The service must have a valid price before invoicing.' })
    }
    const invoiceNumber = `AAC-${new Date().getFullYear()}-${String(bookingId).padStart(6, '0')}`
    const invoiceResult = await client.query(
      `INSERT INTO invoices (invoice_number, booking_id, customer_id, amount_cents, currency, status, description, issued_by_admin_id)
       VALUES ($1, $2, $3, $4, 'eur', 'open', $5, $6) RETURNING *`,
      [invoiceNumber, bookingId, booking.customer_id, amountCents, `Service: ${booking.service}`, req.admin.id]
    )
    await client.query('COMMIT')
    return res.status(201).json({ success: true, invoice: invoiceResult.rows[0] })
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error('Create invoice error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to create invoice.' })
  } finally {
    client.release()
  }
})

// Admin invoice and payment overview.
app.get('/api/admin/payments', authenticateAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT i.*, b.customer_name, b.email, b.service, b.preferred_date,
              p.id AS payment_id, p.status AS payment_status, p.provider, p.paid_at,
              p.refunded_cents, p.created_at AS payment_created_at
       FROM invoices i JOIN bookings b ON b.id = i.booking_id
       LEFT JOIN LATERAL (SELECT * FROM payments WHERE invoice_id = i.id ORDER BY created_at DESC LIMIT 1) p ON TRUE
       ORDER BY i.created_at DESC, i.id DESC`
    )
    return res.json({ success: true, invoices: result.rows })
  } catch (error) {
    console.error('Admin payments error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to retrieve payments.' })
  }
})

// Customer invoice and payment history.
app.get('/api/customers/me/payments', authenticateCustomer, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT i.id AS invoice_id, i.invoice_number, i.booking_id, i.amount_cents, i.currency,
              i.status AS invoice_status, i.description, i.issued_at, i.paid_at,
              b.service, b.preferred_date,
              p.id AS payment_id, p.status AS payment_status, p.provider, p.created_at AS payment_created_at
       FROM invoices i JOIN bookings b ON b.id = i.booking_id
       LEFT JOIN LATERAL (SELECT * FROM payments WHERE invoice_id = i.id ORDER BY created_at DESC LIMIT 1) p ON TRUE
       WHERE i.customer_id = $1 ORDER BY i.created_at DESC, i.id DESC`, [req.customer.id]
    )
    return res.json({ success: true, payments: result.rows })
  } catch (error) {
    console.error('Customer payments error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to retrieve your payment history.' })
  }
})

// Customer requests a hosted Stripe Checkout session for their own open invoice.
app.post('/api/customers/me/invoices/:id/checkout', authenticateCustomer, async (req, res) => {
  const stripe = getStripeClient()
  if (!stripe) return res.status(503).json({ success: false, message: 'Online payments are not configured yet.' })
  const client = await pool.connect()
  try {
    const invoiceId = Number(req.params.id)
    if (!Number.isInteger(invoiceId) || invoiceId <= 0) return res.status(400).json({ success: false, message: 'Invalid invoice ID.' })
    await client.query('BEGIN')
    const invoiceResult = await client.query(
      `SELECT i.*, c.email, c.name FROM invoices i
       JOIN customers c ON c.id = i.customer_id
       WHERE i.id = $1 AND i.customer_id = $2 FOR UPDATE OF i`, [invoiceId, req.customer.id]
    )
    const invoice = invoiceResult.rows[0]
    if (!invoice) {
      await client.query('ROLLBACK')
      return res.status(404).json({ success: false, message: 'Invoice not found.' })
    }
    if (invoice.status === 'paid') {
      await client.query('ROLLBACK')
      return res.status(409).json({ success: false, message: 'This invoice has already been paid.' })
    }
    if (invoice.status !== 'open') {
      await client.query('ROLLBACK')
      return res.status(409).json({ success: false, message: 'This invoice is not payable.' })
    }
    const existing = await client.query(
      `SELECT * FROM payments WHERE invoice_id = $1 AND status = 'pending' AND checkout_expires_at > CURRENT_TIMESTAMP ORDER BY created_at DESC LIMIT 1`, [invoiceId]
    )
    if (existing.rows[0]?.stripe_checkout_session_id) {
      const session = await stripe.checkout.sessions.retrieve(existing.rows[0].stripe_checkout_session_id)
      if (session.url && session.status === 'open') {
        await client.query('COMMIT')
        return res.json({ success: true, checkout_url: session.url })
      }
    }
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: invoice.email,
      client_reference_id: String(invoice.id),
      metadata: { invoice_id: String(invoice.id), customer_id: String(req.customer.id), booking_id: String(invoice.booking_id) },
      line_items: [{
        quantity: 1,
        price_data: {
          currency: invoice.currency,
          unit_amount: invoice.amount_cents,
          product_data: { name: `Arctic Auto Clinic invoice ${invoice.invoice_number}`, description: invoice.description },
        },
      }],
      success_url: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/customer/payments?payment=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/customer/payments?payment=cancelled`,
    })
    await client.query(
      `INSERT INTO payments (invoice_id, customer_id, amount_cents, currency, status, provider, stripe_checkout_session_id, checkout_expires_at)
       VALUES ($1, $2, $3, $4, 'pending', 'stripe', $5, to_timestamp($6))`,
      [invoice.id, req.customer.id, invoice.amount_cents, invoice.currency, session.id, session.expires_at]
    )
    await client.query('COMMIT')
    return res.json({ success: true, checkout_url: session.url })
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error('Create checkout session error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to start checkout. Please try again.' })
  } finally {
    client.release()
  }
})

// Admin issues a Stripe refund for a paid payment.
app.post('/api/admin/payments/:id/refund', authenticateAdmin, async (req, res) => {
  const stripe = getStripeClient()
  if (!stripe) return res.status(503).json({ success: false, message: 'Stripe is not configured.' })
  const client = await pool.connect()
  try {
    const paymentId = Number(req.params.id)
    if (!Number.isInteger(paymentId) || paymentId <= 0) return res.status(400).json({ success: false, message: 'Invalid payment ID.' })
    const paymentResult = await client.query('SELECT * FROM payments WHERE id = $1', [paymentId])
    const payment = paymentResult.rows[0]
    if (!payment) return res.status(404).json({ success: false, message: 'Payment not found.' })
    if (payment.status !== 'paid' || !payment.stripe_payment_intent_id) {
      return res.status(409).json({ success: false, message: 'Only Stripe payments confirmed as paid can be refunded.' })
    }
    const refund = await stripe.refunds.create({ payment_intent: payment.stripe_payment_intent_id }, { idempotencyKey: `aac-payment-${payment.id}-refund` })
    return res.json({ success: true, refund: { id: refund.id, status: refund.status }, message: 'Refund request submitted. Payment status will update through the Stripe webhook.' })
  } catch (error) {
    console.error('Refund payment error:', error.message)
    return res.status(500).json({ success: false, message: 'Unable to process refund.' })
  } finally {
    client.release()
  }
})

// Start server
app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`)
})
