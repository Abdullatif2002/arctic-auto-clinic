import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

type AvailableSlot = {
  startTime: string
  endTime: string
}

type Booking = {
  id: number
  customer_name: string
  registration: string
  service: string
  service_id: number | null
  service_name: string
  preferred_date: string
  preferred_time: string | null
  message: string | null
  status: string
  created_at: string
  service_price: number | null
  service_duration_minutes: number | null
}

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000'

function formatDate(value: string) {
  const date = value.includes('T') ? new Date(value) : new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('en-FI', { day: 'numeric', month: 'long', year: 'numeric' }).format(date)
}

function formatTime(value: string | null) {
  if (!value) return 'Not specified'
  return value.slice(0, 5)
}

function statusClass(status: string) {
  switch (status.toLowerCase()) {
    case 'approved': return 'bg-blue-50 text-blue-700'
    case 'in_progress': case 'in progress': return 'bg-purple-50 text-purple-700'
    case 'completed': return 'bg-green-50 text-green-700'
    case 'cancelled': return 'bg-gray-100 text-gray-600'
    case 'rejected': return 'bg-red-50 text-red-700'
    default: return 'bg-amber-50 text-amber-700'
  }
}

function CustomerBookings() {
  const [bookings, setBookings] = useState<Booking[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const [cancellingId, setCancellingId] = useState<number | null>(null)
  const [reschedulingId, setReschedulingId] = useState<number | null>(null)
  const [rescheduleDate, setRescheduleDate] = useState('')
  const [rescheduleTime, setRescheduleTime] = useState('')
  const [availableSlots, setAvailableSlots] = useState<AvailableSlot[]>([])
  const [availabilityLoading, setAvailabilityLoading] = useState(false)
  const [rescheduleError, setRescheduleError] = useState('')
  const [savingReschedule, setSavingReschedule] = useState(false)

  const loadBookings = useCallback(async () => {
    const token = localStorage.getItem('customerToken')
    if (!token) {
      setError('Your session is missing. Please sign in again.')
      setLoading(false)
      return
    }

    try {
      setError('')
      const response = await fetch(`${API_BASE}/api/customers/me/bookings`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const result = await response.json()
      if (response.status === 401) {
        localStorage.removeItem('customerToken')
        throw new Error('Your session has expired. Please sign in again.')
      }
      if (!response.ok || !result.success) {
        throw new Error(result.message || 'Unable to load your bookings.')
      }
      setBookings(result.bookings || [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load your bookings.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void loadBookings() }, [loadBookings])

  useEffect(() => {
    if (reschedulingId === null || !rescheduleDate) {
      setAvailableSlots([])
      setRescheduleTime('')
      return
    }

    const booking = bookings.find((item) => item.id === reschedulingId)
    if (!booking) return

    let active = true
    setAvailabilityLoading(true)
    setAvailableSlots([])
    setRescheduleTime('')
    setRescheduleError('')

    const loadAvailability = async () => {
      try {
        const response = await fetch(
          `${API_BASE}/api/availability?date=${encodeURIComponent(rescheduleDate)}&serviceId=${encodeURIComponent(String(booking.service_id || ''))}`
        )
        const result = await response.json()
        if (!response.ok || !result.success) {
          throw new Error(result.message || 'Unable to load available times.')
        }
        if (active) {
          setAvailableSlots(result.availableSlots || [])
          if (!result.availableSlots?.length) {
            setRescheduleError(result.message || 'No available appointment times for this date.')
          }
        }
      } catch (err) {
        if (active) setRescheduleError(err instanceof Error ? err.message : 'Unable to load available times.')
      } finally {
        if (active) setAvailabilityLoading(false)
      }
    }

    void loadAvailability()
    return () => { active = false }
  }, [reschedulingId, rescheduleDate, bookings])

  function openReschedule(booking: Booking) {
    setReschedulingId(booking.id)
    setRescheduleDate(booking.preferred_date.slice(0, 10))
    setRescheduleTime('')
    setRescheduleError('')
    setActionMessage('')
  }

  async function saveReschedule(id: number) {
    const token = localStorage.getItem('customerToken')
    if (!token) {
      setRescheduleError('Your session is missing. Please sign in again.')
      return
    }
    if (!rescheduleDate || !rescheduleTime) {
      setRescheduleError('Please choose a date and available time.')
      return
    }

    setSavingReschedule(true)
    setRescheduleError('')
    try {
      const response = await fetch(`${API_BASE}/api/customers/me/bookings/${id}/reschedule`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ date: rescheduleDate, time: rescheduleTime }),
      })
      const result = await response.json()
      if (!response.ok || !result.success) {
        throw new Error(result.message || 'Unable to reschedule this booking.')
      }
      setReschedulingId(null)
      setActionMessage(`Booking #${id} was rescheduled successfully.`)
      await loadBookings()
    } catch (err) {
      setRescheduleError(err instanceof Error ? err.message : 'Unable to reschedule this booking.')
    } finally {
      setSavingReschedule(false)
    }
  }

  async function cancelBooking(id: number) {
    if (!window.confirm(`Are you sure you want to cancel booking #${id}?`)) return
    const token = localStorage.getItem('customerToken')
    if (!token) {
      setError('Your session is missing. Please sign in again.')
      return
    }

    setCancellingId(id)
    setActionMessage('')
    try {
      const response = await fetch(`${API_BASE}/api/customers/me/bookings/${id}/cancel`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
      })
      const result = await response.json()
      if (!response.ok || !result.success) {
        throw new Error(result.message || 'Unable to cancel this booking.')
      }
      setActionMessage(`Booking #${id} was cancelled successfully.`)
      await loadBookings()
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : 'Unable to cancel this booking.')
    } finally {
      setCancellingId(null)
    }
  }

  return (
    <div className="min-h-screen bg-[#f5f8f7] text-[#172b35]">
      <header className="flex items-center justify-between border-b border-[#e7eceb] bg-white px-[7%] py-5">
        <Link to="/" className="font-['Manrope'] text-2xl font-extrabold tracking-tight">
          Arctic<span className="text-[#e66b3c]">Auto</span>
        </Link>
        <nav className="flex items-center gap-3 text-sm font-semibold">
          <Link to="/" className="text-[#52616a] hover:text-[#e66b3c]">Home</Link>
          <Link to="/customer/profile" className="text-[#52616a] hover:text-[#e66b3c]">My Profile</Link>
          <Link to="/customer/vehicles" className="text-[#52616a] hover:text-[#e66b3c]">My Vehicles</Link>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-12">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-2 text-xs font-extrabold tracking-[2px] text-[#e66b3c]">CUSTOMER ACCOUNT</p>
            <h1 className="font-['Manrope'] text-3xl font-extrabold tracking-tight sm:text-4xl">My Bookings</h1>
            <p className="mt-2 text-sm text-[#697780]">View and manage your service appointments.</p>
          </div>
          <Link to="/#booking-form" className="rounded-lg bg-[#e66b3c] px-5 py-3 text-sm font-bold text-white hover:bg-[#cb5428]">
            Book a Service
          </Link>
        </div>

        {actionMessage && (
          <p role="status" className="mb-5 rounded-xl border border-[#e7eceb] bg-white px-4 py-3 text-sm font-semibold">
            {actionMessage}
          </p>
        )}

        {loading ? (
          <div className="rounded-2xl border border-[#e7eceb] bg-white p-10 text-center text-[#697780]">Loading your bookings...</div>
        ) : error ? (
          <div className="rounded-2xl border border-red-100 bg-white p-8 text-center">
            <p className="font-semibold text-red-700">{error}</p>
            <button onClick={() => { setLoading(true); void loadBookings() }} className="mt-4 rounded-lg bg-[#e66b3c] px-5 py-2.5 text-sm font-bold text-white">Try again</button>
          </div>
        ) : bookings.length === 0 ? (
          <div className="rounded-2xl border border-[#e7eceb] bg-white p-12 text-center">
            <div className="text-4xl">🚗</div>
            <h2 className="mt-4 text-xl font-extrabold">No bookings yet</h2>
            <p className="mt-2 text-sm text-[#697780]">Your service appointments will appear here after you book.</p>
            <Link to="/#booking-form" className="mt-6 inline-flex rounded-lg bg-[#e66b3c] px-5 py-3 text-sm font-bold text-white">Make your first booking</Link>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="text-sm font-semibold text-[#697780]">{bookings.length} booking{bookings.length === 1 ? '' : 's'} found</div>
            {bookings.map((booking) => {
              const canCancel = ['pending', 'approved'].includes(booking.status.toLowerCase())
              return (
                <article key={booking.id} className="rounded-2xl border border-[#e7eceb] bg-white p-6 shadow-sm sm:p-7">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#edf0f0] pb-5">
                    <div>
                      <p className="text-xs font-bold tracking-wider text-[#849097]">BOOKING #{booking.id}</p>
                      <h2 className="mt-2 text-xl font-extrabold">{booking.service_name || booking.service}</h2>
                    </div>
                    <span className={`rounded-full px-3 py-1.5 text-xs font-extrabold capitalize ${statusClass(booking.status)}`}>
                      {booking.status.replaceAll('_', ' ')}
                    </span>
                  </div>
                  <div className="grid gap-5 py-5 sm:grid-cols-2 lg:grid-cols-3">
                    <div><p className="text-xs font-bold text-[#849097]">APPOINTMENT DATE</p><p className="mt-1 font-semibold">{formatDate(booking.preferred_date)}</p></div>
                    <div><p className="text-xs font-bold text-[#849097]">APPOINTMENT TIME</p><p className="mt-1 font-semibold">{formatTime(booking.preferred_time)}</p></div>
                    <div><p className="text-xs font-bold text-[#849097]">VEHICLE REGISTRATION</p><p className="mt-1 font-semibold">{booking.registration || '—'}</p></div>
                    {booking.service_duration_minutes != null && <div><p className="text-xs font-bold text-[#849097]">ESTIMATED DURATION</p><p className="mt-1 font-semibold">{booking.service_duration_minutes} minutes</p></div>}
                    {booking.service_price != null && <div><p className="text-xs font-bold text-[#849097]">SERVICE PRICE</p><p className="mt-1 font-semibold">€{Number(booking.service_price).toFixed(2)}</p></div>}
                  </div>
                  {booking.message && <div className="rounded-xl bg-[#f8faf9] p-4"><p className="text-xs font-bold text-[#849097]">CUSTOMER NOTE</p><p className="mt-1 whitespace-pre-wrap text-sm text-[#52616a]">{booking.message}</p></div>}
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-[#849097]">Requested on {formatDate(booking.created_at)}</p>
                    {canCancel && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => openReschedule(booking)}
                          className="rounded-lg border border-[#e66b3c] px-4 py-2.5 text-sm font-bold text-[#d95e32] transition hover:bg-[#fff5f0]"
                        >
                          Reschedule
                        </button>
                        <button
                          type="button"
                          disabled={cancellingId === booking.id}
                          onClick={() => void cancelBooking(booking.id)}
                          className="rounded-lg border border-red-200 px-4 py-2.5 text-sm font-bold text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                        >
                          {cancellingId === booking.id ? 'Cancelling...' : 'Cancel booking'}
                        </button>
                      </div>
                    )}
                  </div>
                  {reschedulingId === booking.id && (
                    <div className="mt-5 rounded-xl border border-[#f1d2c4] bg-[#fffaf7] p-5">
                      <h3 className="font-extrabold">Reschedule booking #{booking.id}</h3>
                      <p className="mt-1 text-sm text-[#697780]">Choose a new date, then select an available appointment time.</p>
                      <div className="mt-4 grid gap-4 sm:grid-cols-2">
                        <label className="flex flex-col gap-2 text-sm font-bold">
                          New date
                          <input
                            type="date"
                            min={new Date().toISOString().split('T')[0]}
                            value={rescheduleDate}
                            onChange={(event) => setRescheduleDate(event.target.value)}
                            className="rounded-lg border border-[#d9e0df] bg-white px-3 py-3 font-normal outline-none focus:border-[#e66b3c]"
                          />
                        </label>
                        <label className="flex flex-col gap-2 text-sm font-bold">
                          Available time
                          <select
                            value={rescheduleTime}
                            onChange={(event) => setRescheduleTime(event.target.value)}
                            disabled={!rescheduleDate || availabilityLoading || availableSlots.length === 0}
                            className="rounded-lg border border-[#d9e0df] bg-white px-3 py-3 font-normal outline-none focus:border-[#e66b3c] disabled:bg-gray-100"
                          >
                            <option value="">{availabilityLoading ? 'Loading times...' : 'Choose a time'}</option>
                            {availableSlots.map((slot) => (
                              <option key={slot.startTime} value={slot.startTime}>{slot.startTime} – {slot.endTime}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                      {rescheduleError && <p role="alert" className="mt-3 text-sm font-medium text-red-600">{rescheduleError}</p>}
                      <div className="mt-4 flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={savingReschedule || availabilityLoading || !rescheduleTime}
                          onClick={() => void saveReschedule(booking.id)}
                          className="rounded-lg bg-[#e66b3c] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#cb5428] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {savingReschedule ? 'Saving...' : 'Confirm new appointment'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setReschedulingId(null)}
                          disabled={savingReschedule}
                          className="rounded-lg border border-[#d9e0df] px-4 py-2.5 text-sm font-bold text-[#52616a] hover:bg-white"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </main>
    </div>
  )
}

export default CustomerBookings
