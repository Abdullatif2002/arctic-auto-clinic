import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000'
type Payment = {
  invoice_id: number; invoice_number: string; booking_id: number; amount_cents: number; currency: string
  invoice_status: string; description: string; issued_at: string; paid_at: string | null
  service: string; preferred_date: string; payment_id: number | null; payment_status: string | null
  provider: string | null; payment_created_at: string | null
}
const money = (cents: number, currency: string) => new Intl.NumberFormat('en-FI', { style: 'currency', currency: (currency || 'eur').toUpperCase() }).format(cents / 100)
const date = (value: string | null) => value ? new Date(value).toLocaleDateString('en-FI') : '—'

export default function CustomerPayments() {
  const [items, setItems] = useState<Payment[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<number | null>(null)
  const [notice, setNotice] = useState('')
  const [params] = useSearchParams()

  const load = useCallback(async () => {
    const token = localStorage.getItem('customerToken')
    if (!token) { setError('Please sign in to view your invoices and payments.'); setLoading(false); return }
    try {
      setError('')
      const response = await fetch(`${API}/api/customers/me/payments`, { headers: { Authorization: `Bearer ${token}` } })
      const data = await response.json()
      if (!response.ok || !data.success) throw new Error(data.message || 'Unable to load payment history.')
      setItems(data.payments || [])
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load payments.') }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const state = params.get('payment')
    if (state === 'success') setNotice('Checkout completed. Your payment status will update after Stripe confirms it.')
    if (state === 'cancelled') setNotice('Checkout was cancelled. Your invoice remains available for payment.')
  }, [params])

  const pay = async (invoiceId: number) => {
    const token = localStorage.getItem('customerToken')
    if (!token) { setError('Please sign in again.'); return }
    setBusy(invoiceId); setError('')
    try {
      const response = await fetch(`${API}/api/customers/me/invoices/${invoiceId}/checkout`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}` },
      })
      const data = await response.json()
      if (!response.ok || !data.success || !data.checkout_url) throw new Error(data.message || 'Unable to start checkout.')
      window.location.assign(data.checkout_url)
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to start checkout.'); setBusy(null) }
  }

  return <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900">
    <div className="mx-auto max-w-5xl">
      <Link to="/" className="text-sm font-semibold text-blue-700 hover:underline">← Back to home</Link>
      <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-sm font-semibold uppercase tracking-wider text-blue-700">Customer account</p><h1 className="mt-1 text-3xl font-bold">My payments & invoices</h1><p className="mt-2 text-slate-600">View invoices, payment status and securely pay open invoices.</p></div>
        <button onClick={() => { setLoading(true); void load() }} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-100">Refresh</button>
      </div>
      {notice && <div className="mt-5 rounded-lg border border-blue-200 bg-blue-50 p-4 text-blue-800">{notice}</div>}
      {error && <div role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</div>}
      {loading ? <p className="mt-8 text-slate-600">Loading your invoices…</p> : items.length === 0 ? <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center"><h2 className="text-lg font-semibold">No invoices yet</h2><p className="mt-2 text-sm text-slate-600">Invoices will appear here after the clinic completes your service and issues an invoice.</p></div> :
        <div className="mt-8 grid gap-4">{items.map(item => <article key={item.invoice_id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{item.invoice_number}</p><h2 className="mt-1 text-lg font-bold">{item.service || item.description}</h2><p className="mt-1 text-sm text-slate-600">Booking #{item.booking_id} · Service date {date(item.preferred_date)}</p></div><span className={`rounded-full px-3 py-1 text-xs font-semibold ${item.invoice_status === 'paid' ? 'bg-green-100 text-green-800' : item.invoice_status === 'refunded' ? 'bg-purple-100 text-purple-800' : 'bg-amber-100 text-amber-800'}`}>{item.invoice_status}</span></div>
          <div className="mt-5 flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs text-slate-500">Invoice amount</p><p className="text-2xl font-bold">{money(item.amount_cents, item.currency)}</p><p className="mt-1 text-xs text-slate-500">Issued {date(item.issued_at)} · Payment: {item.payment_status || 'Not started'}</p>{item.paid_at && <p className="text-xs text-green-700">Paid {date(item.paid_at)}</p>}</div>
          {item.invoice_status === 'open' && <button disabled={busy === item.invoice_id} onClick={() => void pay(item.invoice_id)} className="rounded-lg bg-blue-700 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">{busy === item.invoice_id ? 'Connecting to Stripe…' : 'Pay securely'}</button>}</div>
        </article>)}</div>}
    </div>
  </main>
}
