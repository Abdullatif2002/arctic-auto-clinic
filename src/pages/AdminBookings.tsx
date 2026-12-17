import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'

interface Booking {
  id: number
  customer_name: string
  email: string
  phone: string
  registration: string
  service: string
  service_name?: string
  service_id: number | null
  service_price?: string | number | null
  service_duration_minutes?: number | null
  preferred_date: string
  preferred_time: string | null
  message: string | null
  status: string
  created_at: string
}

interface BookingHistory {
  id: number
  booking_id: number
  previous_status: string | null
  new_status: string
  note: string | null
  changed_at: string
  changed_by: string | null
}

const API = `${(import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '')}/api`
const transitions: Record<string, string[]> = {
  pending: ['approved', 'rejected', 'cancelled'],
  approved: ['in_progress', 'cancelled'],
  in_progress: ['completed'],
  completed: [],
  rejected: [],
  cancelled: [],
}

const statusLabel: Record<string, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

// Keep date-only values as calendar dates. For ISO timestamps, convert to
// the browser's local date so a UTC timestamp near midnight is not shown
// as the previous day in Finland (or another positive-offset timezone).
function toLocalDateInputValue(value: string) {
  if (!value) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value

  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value.slice(0, 10)

  const year = parsed.getFullYear()
  const month = String(parsed.getMonth() + 1).padStart(2, '0')
  const day = String(parsed.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatDate(value: string) {
  const date = toLocalDateInputValue(value)
  const [year, month, day] = date.split('-').map(Number)
  if (!year || !month || !day) return value
  return new Date(year, month - 1, day).toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
  })
}

function getLocalToday() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function statusStyle(status: string) {
  switch (status) {
    case 'approved': return 'bg-green-100 text-green-700'
    case 'in_progress': return 'bg-blue-100 text-blue-700'
    case 'completed': return 'bg-emerald-100 text-emerald-800'
    case 'rejected':
    case 'cancelled': return 'bg-red-100 text-red-700'
    default: return 'bg-orange-100 text-orange-700'
  }
}

function AdminBookings() {
  const navigate = useNavigate()
  const [bookings, setBookings] = useState<Booking[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [serviceFilter, setServiceFilter] = useState('all')
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null)
  const [history, setHistory] = useState<BookingHistory[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [actionLoading, setActionLoading] = useState(false)
  const [actionError, setActionError] = useState('')
  const [statusNote, setStatusNote] = useState('')
  const [rescheduleOpen, setRescheduleOpen] = useState(false)
  const [rescheduleDate, setRescheduleDate] = useState('')
  const [rescheduleTime, setRescheduleTime] = useState('')

  const adminInfo = useMemo(() => {
    try { return JSON.parse(sessionStorage.getItem('adminInfo') || '{}') }
    catch { return {} }
  }, [])

  const handleLogout = useCallback(() => {
    sessionStorage.removeItem('adminToken')
    sessionStorage.removeItem('adminInfo')
    navigate('/admin/login', { replace: true })
  }, [navigate])

  const fetchBookings = useCallback(async () => {
    const token = sessionStorage.getItem('adminToken')
    if (!token) { handleLogout(); return }

    try {
      setLoading(true)
      setError('')
      const response = await fetch(`${API}/bookings`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (response.status === 401) { handleLogout(); return }
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Failed to fetch bookings.')
      setBookings(data.bookings || [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }, [handleLogout])

  useEffect(() => { void fetchBookings() }, [fetchBookings])

  const loadHistory = async (bookingId: number) => {
    const token = sessionStorage.getItem('adminToken')
    if (!token) { handleLogout(); return }
    try {
      setHistoryLoading(true)
      const response = await fetch(`${API}/bookings/${bookingId}/history`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (response.status === 401) { handleLogout(); return }
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to load booking history.')
      setHistory(data.history || [])
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to load booking history.')
    } finally {
      setHistoryLoading(false)
    }
  }

  const openDetails = (booking: Booking) => {
    setSelectedBooking(booking)
    setHistory([])
    setActionError('')
    setStatusNote('')
    setRescheduleOpen(false)
    setRescheduleDate(toLocalDateInputValue(booking.preferred_date || ''))
    setRescheduleTime(booking.preferred_time?.slice(0, 5) || '')
    void loadHistory(booking.id)
  }

  const updateStatus = async (nextStatus: string) => {
    if (!selectedBooking) return
    const token = sessionStorage.getItem('adminToken')
    if (!token) { handleLogout(); return }

    const confirmation = nextStatus === 'cancelled'
      ? 'Cancel this booking?'
      : `Change booking status to ${statusLabel[nextStatus] || nextStatus}?`
    if (!window.confirm(confirmation)) return

    try {
      setActionLoading(true)
      setActionError('')
      const response = await fetch(`${API}/bookings/${selectedBooking.id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: nextStatus, note: statusNote.trim() }),
      })
      if (response.status === 401) { handleLogout(); return }
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to update booking status.')
      setSelectedBooking((current) => current ? { ...current, ...data.booking } : current)
      setStatusNote('')
      setNotice(data.message || 'Booking status updated.')
      await fetchBookings()
      await loadHistory(selectedBooking.id)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update booking status.')
    } finally {
      setActionLoading(false)
    }
  }

  const rescheduleBooking = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedBooking) return
    const token = sessionStorage.getItem('adminToken')
    if (!token) { handleLogout(); return }
    if (!rescheduleDate || !rescheduleTime) {
      setActionError('Choose both an appointment date and time.')
      return
    }

    try {
      setActionLoading(true)
      setActionError('')
      const response = await fetch(`${API}/bookings/${selectedBooking.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ date: rescheduleDate, time: rescheduleTime }),
      })
      if (response.status === 401) { handleLogout(); return }
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to reschedule booking.')
      setSelectedBooking((current) => current ? { ...current, ...data.booking } : current)
      setRescheduleOpen(false)
      setNotice(data.message || 'Booking rescheduled successfully.')
      await fetchBookings()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to reschedule booking.')
    } finally {
      setActionLoading(false)
    }
  }

  const serviceOptions = [...new Set(bookings.map((booking) => booking.service_name || booking.service).filter(Boolean))]
  const filteredBookings = bookings.filter((booking) => {
    const query = searchTerm.toLowerCase().trim()
    const matchesSearch = [
      booking.customer_name, booking.email, booking.phone, booking.registration,
      String(booking.id),
    ].some((value) => String(value || '').toLowerCase().includes(query))
    const matchesStatus = statusFilter === 'all' || booking.status === statusFilter
    const matchesService = serviceFilter === 'all' || (booking.service_name || booking.service) === serviceFilter
    return matchesSearch && matchesStatus && matchesService
  })

  const pendingCount = bookings.filter((booking) => booking.status === 'pending').length
  const activeCount = bookings.filter((booking) => ['approved', 'in_progress'].includes(booking.status)).length
  const completedCount = bookings.filter((booking) => booking.status === 'completed').length
  const cancelledCount = bookings.filter((booking) => ['cancelled', 'rejected'].includes(booking.status)).length
  const summaryCards: { label: string; value: number; style: string; caption: string }[] = [
    { label: 'Total bookings', value: bookings.length, style: 'bg-slate-50 text-slate-700', caption: 'All requests' },
    { label: 'Pending requests', value: pendingCount, style: 'bg-orange-50 text-orange-700', caption: 'Awaiting approval' },
    { label: 'Active work', value: activeCount, style: 'bg-blue-50 text-blue-700', caption: 'Approved / in progress' },
    { label: 'Completed', value: completedCount, style: 'bg-emerald-50 text-emerald-700', caption: 'Finished jobs' },
  ]

  return (
    <div className="min-h-screen bg-[#f5f7fa] text-[#172b35] md:flex">
      <aside className="flex w-full flex-col bg-[#172b35] text-white md:min-h-screen md:w-[250px] md:shrink-0">
        <div className="border-b border-white/10 px-7 py-7">
          <h1 className="font-['Manrope'] text-2xl font-extrabold">Arctic<span className="text-[#e66b3c]">Auto</span></h1>
          <p className="mt-1 text-xs text-gray-400">Management System</p>
        </div>
        <nav className="flex gap-2 overflow-x-auto p-4 md:flex-1 md:flex-col">
          <a href="/admin" className="flex shrink-0 items-center gap-3 rounded-lg px-4 py-3 text-sm text-gray-300 transition hover:bg-white/10">▦ Dashboard</a>
          <a href="/admin/bookings" className="flex shrink-0 items-center gap-3 rounded-lg bg-[#e66b3c] px-4 py-3 text-sm font-semibold">📋 Bookings</a>
          <a href="/admin/services" className="flex shrink-0 items-center gap-3 rounded-lg px-4 py-3 text-sm text-gray-300 transition hover:bg-white/10">🔧 Services</a>
          <a href="/" className="flex shrink-0 items-center gap-3 rounded-lg px-4 py-3 text-sm text-gray-300 transition hover:bg-white/10">🌐 Visit Website</a>
          <button onClick={handleLogout} className="flex shrink-0 items-center gap-3 rounded-lg px-4 py-3 text-left text-sm text-gray-300 transition hover:bg-red-500/20 hover:text-white">↪ Logout</button>
        </nav>
        <div className="hidden border-t border-white/10 p-5 text-xs text-gray-400 md:block">
          Arctic Auto Clinic
          <p className="mt-1">Admin Panel</p>
          <p className="mt-3 text-white">{adminInfo.name || 'Administrator'}</p>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-5 py-8 md:px-9">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-[#e66b3c]">MANAGEMENT</p>
            <h2 className="mt-2 font-['Manrope'] text-3xl font-extrabold">Booking Management</h2>
            <p className="mt-2 text-sm text-gray-500">Review requests, manage booking progress and reschedule appointments.</p>
          </div>
          <button onClick={() => navigate('/admin')} className="rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm font-semibold transition hover:bg-gray-50">← Dashboard</button>
        </header>

        <section className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {summaryCards.map((card) => (
            <article key={card.label} className="rounded-xl border border-gray-100 bg-white p-5 shadow-sm">
              <p className="text-sm font-medium text-gray-500">{card.label}</p>
              <p className="mt-2 text-3xl font-extrabold">{card.value}</p>
              <span className={`mt-3 inline-block rounded-full px-3 py-1 text-xs font-bold ${card.style}`}>{card.caption}</span>
            </article>
          ))}
        </section>

        {notice && <div role="status" className="mb-5 flex items-center justify-between rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-700">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss message">×</button></div>}
        {error && <div role="alert" className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

        <section className="overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-6 py-5">
            <div>
              <h3 className="text-lg font-bold">All Bookings</h3>
              <p className="mt-1 text-sm text-gray-500">Showing {filteredBookings.length} of {bookings.length} bookings · {cancelledCount} rejected or cancelled</p>
            </div>
            <button onClick={() => void fetchBookings()} disabled={loading} className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-semibold transition hover:bg-gray-50 disabled:opacity-50">↻ {loading ? 'Loading...' : 'Refresh'}</button>
          </div>

          <div className="grid gap-4 border-b border-gray-100 px-6 py-5 md:grid-cols-3">
            <div>
              <label htmlFor="booking-search" className="mb-2 block text-sm font-semibold text-gray-600">Search bookings</label>
              <input id="booking-search" type="search" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Name, email, phone, ID or plate..." className="w-full rounded-lg border border-gray-200 px-4 py-3 text-sm outline-none focus:border-[#e66b3c] focus:ring-2 focus:ring-orange-100" />
            </div>
            <div>
              <label htmlFor="status-filter" className="mb-2 block text-sm font-semibold text-gray-600">Booking status</label>
              <select id="status-filter" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm outline-none focus:border-[#e66b3c]">
                <option value="all">All statuses</option>
                {Object.keys(statusLabel).map((status) => <option key={status} value={status}>{statusLabel[status]}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="service-filter" className="mb-2 block text-sm font-semibold text-gray-600">Service</label>
              <select id="service-filter" value={serviceFilter} onChange={(event) => setServiceFilter(event.target.value)} className="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm outline-none focus:border-[#e66b3c]">
                <option value="all">All services</option>
                {serviceOptions.map((service) => <option key={service} value={service}>{service}</option>)}
              </select>
            </div>
          </div>

          {loading ? <div className="p-12 text-center text-gray-500">Loading bookings...</div> : filteredBookings.length === 0 ? (
            <div className="p-12 text-center text-gray-500">{bookings.length ? 'No bookings match your filters.' : 'No bookings found.'}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1050px] text-left text-sm">
                <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                  <tr>
                    <th className="px-5 py-4">Booking</th><th className="px-5 py-4">Customer</th><th className="px-5 py-4">Vehicle</th><th className="px-5 py-4">Service</th><th className="px-5 py-4">Appointment</th><th className="px-5 py-4">Status</th><th className="px-5 py-4">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredBookings.map((booking) => (
                    <tr key={booking.id} className="transition hover:bg-gray-50">
                      <td className="px-5 py-5 font-semibold">#{booking.id}<p className="mt-1 text-xs font-normal text-gray-400">{formatDate(booking.created_at)}</p></td>
                      <td className="px-5 py-5"><p className="font-semibold">{booking.customer_name}</p><p className="mt-1 text-xs text-gray-500">{booking.email}</p><p className="mt-1 text-xs text-gray-500">{booking.phone}</p></td>
                      <td className="px-5 py-5 font-medium">{booking.registration}</td>
                      <td className="px-5 py-5">{booking.service_name || booking.service}</td>
                      <td className="whitespace-nowrap px-5 py-5">{formatDate(booking.preferred_date)}<p className="mt-1 text-xs text-gray-500">{booking.preferred_time?.slice(0, 5) || 'Time not set'}</p></td>
                      <td className="px-5 py-5"><span className={`rounded-full px-3 py-1.5 text-xs font-bold ${statusStyle(booking.status)}`}>{statusLabel[booking.status] || booking.status}</span></td>
                      <td className="px-5 py-5"><button onClick={() => openDetails(booking)} className="whitespace-nowrap rounded-lg bg-[#172b35] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#e66b3c]">Manage booking</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {selectedBooking && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !actionLoading) setSelectedBooking(null) }}>
            <section role="dialog" aria-modal="true" aria-labelledby="booking-modal-title" className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
              <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-100 bg-white px-6 py-5">
                <div><h3 id="booking-modal-title" className="text-xl font-bold">Booking #{selectedBooking.id}</h3><p className="mt-1 text-sm text-gray-500">Customer, appointment and lifecycle details</p></div>
                <button onClick={() => setSelectedBooking(null)} disabled={actionLoading} aria-label="Close details" className="rounded-lg px-3 py-2 text-2xl text-gray-500 hover:bg-gray-100 disabled:opacity-50">×</button>
              </div>

              <div className="space-y-6 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><p className="text-xs font-semibold uppercase tracking-wide text-gray-400">Current status</p><span className={`mt-2 inline-block rounded-full px-3 py-1.5 text-sm font-bold ${statusStyle(selectedBooking.status)}`}>{statusLabel[selectedBooking.status] || selectedBooking.status}</span></div>
                  <div className="text-right"><p className="text-xs text-gray-400">Appointment</p><p className="mt-1 font-bold">{formatDate(selectedBooking.preferred_date)} · {selectedBooking.preferred_time?.slice(0, 5) || 'Time not set'}</p></div>
                </div>

                <div className="grid gap-5 sm:grid-cols-2">
                  <div className="rounded-xl bg-gray-50 p-4">
                    <h4 className="mb-3 font-bold text-[#e66b3c]">Customer information</h4>
                    <p className="font-semibold">{selectedBooking.customer_name}</p><p className="mt-1 break-all text-sm text-gray-600">{selectedBooking.email}</p><p className="mt-1 text-sm text-gray-600">{selectedBooking.phone}</p>
                  </div>
                  <div className="rounded-xl bg-gray-50 p-4">
                    <h4 className="mb-3 font-bold text-[#e66b3c]">Vehicle & service</h4>
                    <p className="text-xs text-gray-500">Registration</p><p className="font-semibold">{selectedBooking.registration}</p>
                    <p className="mt-2 text-xs text-gray-500">Service</p><p className="font-semibold">{selectedBooking.service_name || selectedBooking.service}</p>
                    {selectedBooking.service_duration_minutes && <p className="mt-1 text-xs text-gray-500">{selectedBooking.service_duration_minutes} minutes</p>}
                  </div>
                </div>

                <div><h4 className="mb-2 font-bold">Customer message</h4><p className="rounded-lg bg-gray-50 p-4 text-sm leading-6 text-gray-700">{selectedBooking.message || 'No additional message provided.'}</p></div>

                {actionError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{actionError}</p>}

                <section className="rounded-xl border border-gray-200 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-bold">Booking lifecycle</h4><span className="text-xs text-gray-500">Allowed next steps only</span></div>
                  <label htmlFor="status-note" className="mb-2 mt-4 block text-sm font-medium text-gray-600">Internal status note (optional)</label>
                  <textarea id="status-note" rows={2} maxLength={1000} value={statusNote} onChange={(event) => setStatusNote(event.target.value)} placeholder="Add a note about this status change..." className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-[#e66b3c]" />
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(transitions[selectedBooking.status] || []).map((next) => (
                      <button key={next} onClick={() => void updateStatus(next)} disabled={actionLoading} className={`rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition disabled:opacity-50 ${next === 'rejected' || next === 'cancelled' ? 'bg-red-600 hover:bg-red-700' : next === 'completed' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-[#172b35] hover:bg-[#e66b3c]'}`}>
                        {actionLoading ? 'Saving...' : `Mark ${statusLabel[next]}`}
                      </button>
                    ))}
                    {!(transitions[selectedBooking.status] || []).length && <p className="py-2 text-sm text-gray-500">This booking is in a final status. No further status changes are allowed.</p>}
                  </div>
                </section>

                { !['completed', 'rejected', 'cancelled'].includes(selectedBooking.status) && (
                  <section className="rounded-xl border border-gray-200 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div><h4 className="font-bold">Reschedule appointment</h4><p className="mt-1 text-xs text-gray-500">The server checks opening hours, service duration and overlapping bookings.</p></div>
                      <button onClick={() => setRescheduleOpen((open) => !open)} className="rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold hover:bg-gray-50">{rescheduleOpen ? 'Close' : 'Change date / time'}</button>
                    </div>
                    {rescheduleOpen && (
                      <form onSubmit={rescheduleBooking} className="mt-4 grid gap-3 sm:grid-cols-3">
                        <div><label htmlFor="reschedule-date" className="mb-1.5 block text-xs font-semibold text-gray-600">New date</label><input id="reschedule-date" type="date" required min={getLocalToday()} value={rescheduleDate} onChange={(event) => setRescheduleDate(event.target.value)} className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm" /></div>
                        <div><label htmlFor="reschedule-time" className="mb-1.5 block text-xs font-semibold text-gray-600">New start time</label><input id="reschedule-time" type="time" required step={1800} value={rescheduleTime} onChange={(event) => setRescheduleTime(event.target.value)} className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm" /></div>
                        <div className="flex items-end"><button type="submit" disabled={actionLoading} className="w-full rounded-lg bg-[#e66b3c] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#cb5428] disabled:opacity-50">{actionLoading ? 'Saving...' : 'Save new schedule'}</button></div>
                      </form>
                    )}
                  </section>
                )}

                <section className="border-t border-gray-100 pt-5">
                  <div className="flex items-center justify-between"><h4 className="font-bold">Status history</h4><button onClick={() => void loadHistory(selectedBooking.id)} disabled={historyLoading} className="text-xs font-semibold text-[#e66b3c] hover:underline">{historyLoading ? 'Loading...' : 'Refresh history'}</button></div>
                  {historyLoading ? <p className="mt-4 text-sm text-gray-500">Loading history...</p> : history.length === 0 ? <p className="mt-4 rounded-lg bg-gray-50 p-4 text-sm text-gray-500">No status history recorded yet.</p> : (
                    <ol className="mt-4 space-y-3">
                      {history.map((item) => (
                        <li key={item.id} className="rounded-lg bg-gray-50 p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{item.previous_status ? `${statusLabel[item.previous_status] || item.previous_status} → ` : 'Created as '}{statusLabel[item.new_status] || item.new_status}</p><time className="text-xs text-gray-500">{new Date(item.changed_at).toLocaleString('en-GB')}</time></div>
                          <p className="mt-1 text-xs text-gray-500">Changed by {item.changed_by || 'System'}</p>
                          {item.note && <p className="mt-2 text-sm text-gray-700">{item.note}</p>}
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              </div>
              <div className="flex justify-end border-t border-gray-100 px-6 py-4"><button onClick={() => setSelectedBooking(null)} disabled={actionLoading} className="rounded-lg bg-[#172b35] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#e66b3c] disabled:opacity-50">Close</button></div>
            </section>
          </div>
        )}

        <footer className="mt-8 text-center text-xs text-gray-400">© {new Date().getFullYear()} Arctic Auto Clinic. Admin Panel.</footer>
      </main>
    </div>
  )
}

export default AdminBookings
