import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000'
type Invoice = {
  id: number; invoice_number: string; booking_id: number; customer_id: number; amount_cents: number
  currency: string; status: string; customer_name: string; email: string; service: string
  preferred_date: string; payment_id: number | null; payment_status: string | null
  provider: string | null; paid_at: string | null; refunded_cents: number | null
}
type Booking = { id: number; customer_name: string; email: string; service: string; status: string; customer_id: number | null }
const money = (cents: number, currency: string) => new Intl.NumberFormat('en-FI', { style: 'currency', currency: (currency || 'eur').toUpperCase() }).format(cents / 100)

export default function AdminPayments() {
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [eligible, setEligible] = useState<Booking[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState<number | null>(null)

  const auth = () => sessionStorage.getItem('adminToken') || ''
  const load = useCallback(async () => {
    const token = auth()
    if (!token) { setError('Admin session missing. Please sign in again.'); setLoading(false); return }
    try {
      setError('')
      const headers = { Authorization: `Bearer ${token}` }
      const [paymentsRes, bookingsRes] = await Promise.all([
        fetch(`${API}/api/admin/payments`, { headers }),
        fetch(`${API}/api/bookings`, { headers }),
      ])
      const [paymentsData, bookingsData] = await Promise.all([paymentsRes.json(), bookingsRes.json()])
      if (!paymentsRes.ok || !paymentsData.success) throw new Error(paymentsData.message || 'Unable to load payments.')
      if (!bookingsRes.ok) throw new Error(bookingsData.message || 'Unable to load bookings.')
      setInvoices(paymentsData.invoices || [])
      setEligible((bookingsData.bookings || []).filter((b: Booking) => b.status === 'completed' && b.customer_id))
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load payment data.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  const createInvoice = async (bookingId: number) => {
    setBusy(bookingId); setError(''); setMessage('')
    try {
      const response = await fetch(`${API}/api/admin/bookings/${bookingId}/invoice`, { method: 'POST', headers: { Authorization: `Bearer ${auth()}` } })
      const data = await response.json()
      if (!response.ok || !data.success) throw new Error(data.message || 'Unable to create invoice.')
      setMessage(`Invoice ${data.invoice.invoice_number} is ready.`)
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to create invoice.') }
    finally { setBusy(null) }
  }

  const refund = async (paymentId: number) => {
    if (!window.confirm('Submit a full refund through Stripe for this payment?')) return
    setBusy(paymentId); setError(''); setMessage('')
    try {
      const response = await fetch(`${API}/api/admin/payments/${paymentId}/refund`, { method: 'POST', headers: { Authorization: `Bearer ${auth()}` } })
      const data = await response.json()
      if (!response.ok || !data.success) throw new Error(data.message || 'Unable to submit refund.')
      setMessage(data.message || 'Refund request submitted. Payment status will update from the Stripe webhook.')
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to submit refund.') }
    finally { setBusy(null) }
  }

  return <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900"><div className="mx-auto max-w-6xl">
    <Link to="/admin" className="text-sm font-semibold text-blue-700 hover:underline">← Admin dashboard</Link>
    <div className="mt-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-sm font-semibold uppercase tracking-wider text-blue-700">Administration</p><h1 className="mt-1 text-3xl font-bold">Payments & invoices</h1><p className="mt-2 text-slate-600">Issue invoices for completed customer bookings and monitor payment status.</p></div><button onClick={() => { setLoading(true); void load() }} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-100">Refresh</button></div>
    {error && <div role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</div>}
    {message && <div className="mt-5 rounded-lg border border-green-200 bg-green-50 p-4 text-green-800">{message}</div>}
    <section className="mt-8 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="text-lg font-bold">Completed bookings ready for invoicing</h2><p className="mt-1 text-sm text-slate-600">Only completed bookings linked to a customer account can be invoiced.</p>
      {loading ? <p className="mt-4 text-slate-500">Loading…</p> : eligible.length === 0 ? <p className="mt-4 text-sm text-slate-500">No eligible completed bookings found.</p> : <div className="mt-4 divide-y divide-slate-100">{eligible.map(b => <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="font-semibold">Booking #{b.id} · {b.service}</p><p className="text-sm text-slate-600">{b.customer_name} · {b.email}</p></div><button disabled={busy === b.id || invoices.some(i => i.booking_id === b.id)} onClick={() => void createInvoice(b.id)} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-40">{invoices.some(i => i.booking_id === b.id) ? 'Invoice created' : busy === b.id ? 'Creating…' : 'Create invoice'}</button></div>)}</div>}
    </section>
    <section className="mt-8"><h2 className="text-xl font-bold">Invoice & payment records</h2>{loading ? <p className="mt-4 text-slate-500">Loading…</p> : invoices.length === 0 ? <p className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-600">No invoices have been issued yet.</p> : <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-100 text-xs uppercase text-slate-600"><tr><th className="p-3">Invoice</th><th className="p-3">Customer</th><th className="p-3">Amount</th><th className="p-3">Invoice status</th><th className="p-3">Payment status</th><th className="p-3">Action</th></tr></thead><tbody className="divide-y divide-slate-100">{invoices.map(i => <tr key={i.id}><td className="p-3 font-semibold">{i.invoice_number}<p className="font-normal text-slate-500">Booking #{i.booking_id}</p></td><td className="p-3">{i.customer_name}<p className="text-slate-500">{i.email}</p></td><td className="p-3 font-semibold">{money(i.amount_cents, i.currency)}</td><td className="p-3 capitalize">{i.status}</td><td className="p-3 capitalize">{i.payment_status || 'Not started'}</td><td className="p-3">{i.payment_id && i.payment_status === 'paid' ? <button disabled={busy === i.payment_id} onClick={() => void refund(i.payment_id!)} className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">Refund</button> : '—'}</td></tr>)}</tbody></table></div>}</section>
  </div></main>
}
