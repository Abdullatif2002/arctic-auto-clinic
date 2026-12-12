
require('dotenv').config()

const express = require('express')
const cors = require('cors')
const { Pool } = require('pg')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const authenticateAdmin = require('./authMiddleware')

const app = express()
const PORT = 5000

app.use(
  cors({
    origin: 'http://localhost:5173',
  }),
)

app.use(express.json())

// Validate JWT secret
if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is missing from .env')
  process.exit(1)
}

// PostgreSQL connection
const pool = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  port: Number(process.env.DB_PORT),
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

async function getBusyBookings(client, date) {
  const result = await client.query(
    `SELECT b.preferred_time, COALESCE(s.duration_minutes, 60) AS duration_minutes
     FROM bookings b
     LEFT JOIN services s ON s.id = b.service_id
     WHERE b.preferred_date = $1::date
       AND b.preferred_time IS NOT NULL
       AND b.status IN ('pending', 'approved')`,
    [date]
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
        message
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *`,
      [
        customerName.trim(),
        email.trim().toLowerCase(),
        phone.trim(),
        registration.trim().toUpperCase(),
        selectedService.name,
        selectedService.id,
        date.trim(),
        requestedTime,
        typeof message === 'string' && message.trim() ? message.trim() : null,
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

// Get all bookings (Protected API)
app.get('/api/bookings', authenticateAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM bookings ORDER BY created_at DESC',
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

// Update booking status (Protected API)
app.patch(
  '/api/bookings/:id/status',
  authenticateAdmin,
  async (req, res) => {
    try {
      const { id } = req.params
      const { status } = req.body

      if (!Number.isInteger(Number(id)) || Number(id) <= 0) {
        return res.status(400).json({
          success: false,
          message: 'Invalid booking ID.',
        })
      }

      const allowedStatuses = ['pending', 'approved', 'rejected']

      if (!allowedStatuses.includes(status)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid booking status.',
        })
      }

      const result = await pool.query(
        `UPDATE bookings
         SET status = $1
         WHERE id = $2
         RETURNING *`,
        [status, Number(id)]
      )

      if (result.rows.length === 0) {
        return res.status(404).json({
          success: false,
          message: 'Booking not found.',
        })
      }

      console.log(`Booking #${id} status updated to ${status}`)

      return res.json({
        success: true,
        message: `Booking status updated to ${status}.`,
        booking: result.rows[0],
      })
    } catch (error) {
      console.error('Update booking status error:', error.message)

      return res.status(500).json({
        success: false,
        message: 'Unable to update booking status.',
      })
    }
  }
)

// Start server
app.listen(PORT, () => {
  console.log(`Server is running at http://localhost:${PORT}`)
})
