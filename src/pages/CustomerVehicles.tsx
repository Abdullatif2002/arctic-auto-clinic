import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000'

type Vehicle = {
  id: number
  customer_id: number
  make: string
  model: string
  registration: string
  year: number | null
  color: string | null
  nickname: string | null
  created_at: string
  updated_at: string
}

type VehicleForm = {
  make: string
  model: string
  registration: string
  year: string
  color: string
  nickname: string
}

type VehicleResponse = {
  success: boolean
  message?: string
  vehicles?: Vehicle[]
  vehicle?: Vehicle
}

const emptyForm: VehicleForm = {
  make: '',
  model: '',
  registration: '',
  year: '',
  color: '',
  nickname: '',
}

function CustomerVehicles() {
  const navigate = useNavigate()
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState<number | null>(null)
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null)
  const [form, setForm] = useState<VehicleForm>(emptyForm)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const request = useCallback(async (endpoint: string, options: RequestInit = {}): Promise<VehicleResponse> => {
    const token = localStorage.getItem('customerToken')
    if (!token) {
      navigate('/customer/login', { replace: true })
      throw new Error('Please sign in to manage your vehicles.')
    }

    const response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        Authorization: `Bearer ${token}`,
        ...options.headers,
      },
    })

    const result = await response.json() as VehicleResponse
    if (response.status === 401) {
      localStorage.removeItem('customerToken')
      navigate('/customer/login', { replace: true })
      throw new Error('Your session has expired. Please sign in again.')
    }
    if (!response.ok) throw new Error(result.message || 'Unable to complete the request.')
    return result
  }, [navigate])

  const loadVehicles = useCallback(async () => {
    setError('')
    try {
      const result = await request('/api/customers/me/vehicles')
      setVehicles(result.vehicles || [])
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load your vehicles.')
    } finally {
      setIsLoading(false)
    }
  }, [request])

  useEffect(() => {
    void loadVehicles()
  }, [loadVehicles])

  function openAddForm() {
    setEditingVehicle(null)
    setForm(emptyForm)
    setError('')
    setNotice('')
    setIsFormOpen(true)
  }

  function openEditForm(vehicle: Vehicle) {
    setEditingVehicle(vehicle)
    setForm({
      make: vehicle.make,
      model: vehicle.model,
      registration: vehicle.registration,
      year: vehicle.year === null ? '' : String(vehicle.year),
      color: vehicle.color || '',
      nickname: vehicle.nickname || '',
    })
    setError('')
    setNotice('')
    setIsFormOpen(true)
  }

  function closeForm() {
    if (isSaving) return
    setIsFormOpen(false)
    setEditingVehicle(null)
    setForm(emptyForm)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')

    const payload = {
      make: form.make.trim(),
      model: form.model.trim(),
      registration: form.registration.trim().toUpperCase(),
      year: form.year.trim() ? Number(form.year) : null,
      color: form.color.trim() || null,
      nickname: form.nickname.trim() || null,
    }

    if (payload.year !== null && (!Number.isInteger(payload.year) || payload.year < 1886 || payload.year > new Date().getFullYear() + 1)) {
      setError(`Enter a valid model year between 1886 and ${new Date().getFullYear() + 1}.`)
      return
    }

    setIsSaving(true)
    try {
      if (editingVehicle) {
        const result = await request(`/api/customers/me/vehicles/${editingVehicle.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
        const updatedVehicle = result.vehicle
        if (updatedVehicle) {
          setVehicles((current) => current.map((vehicle) => vehicle.id === updatedVehicle.id ? updatedVehicle : vehicle))
        }
        setNotice(result.message || 'Vehicle updated successfully.')
      } else {
        const result = await request('/api/customers/me/vehicles', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        if (result.vehicle) setVehicles((current) => [result.vehicle!, ...current])
        setNotice(result.message || 'Vehicle added successfully.')
      }
      setIsFormOpen(false)
      setEditingVehicle(null)
      setForm(emptyForm)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save this vehicle.')
    } finally {
      setIsSaving(false)
    }
  }

  async function handleDelete(vehicle: Vehicle) {
    const label = `${vehicle.make} ${vehicle.model} (${vehicle.registration})`
    if (!window.confirm(`Remove ${label} from your vehicles? This action cannot be undone.`)) return

    setError('')
    setNotice('')
    setIsDeleting(vehicle.id)
    try {
      const result = await request(`/api/customers/me/vehicles/${vehicle.id}`, { method: 'DELETE' })
      setVehicles((current) => current.filter((item) => item.id !== vehicle.id))
      setNotice(result.message || 'Vehicle removed successfully.')
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Unable to remove this vehicle.')
    } finally {
      setIsDeleting(null)
    }
  }

  return (
    <div className="min-h-screen bg-[#f5f8f7] text-[#172b35]">
      <header className="sticky top-0 z-30 border-b border-[#e7eceb] bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Link to="/" className="font-['Manrope'] text-2xl font-extrabold tracking-tight">
            Arctic<span className="text-[#e66b3c]">Auto</span>
          </Link>
          <div className="flex items-center gap-2">
            <Link to="/customer/profile" className="rounded-lg px-3 py-2.5 text-sm font-semibold text-[#697780] transition hover:bg-[#f5f8f7] hover:text-[#172b35]">
              My Profile
            </Link>
            <button
              onClick={() => { localStorage.removeItem('customerToken'); navigate('/', { replace: true }) }}
              className="rounded-lg border border-[#d9e0df] px-4 py-2.5 text-sm font-bold transition hover:border-[#e66b3c] hover:text-[#d95e32]"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-9 sm:px-8 sm:py-12">
        <div className="mb-8 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[2px] text-[#e66b3c]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#e66b3c]" /> Customer account
            </p>
            <h1 className="font-['Manrope'] text-3xl font-extrabold tracking-[-1.3px] sm:text-4xl">My vehicles</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-[#697780]">
              Keep your vehicle details in one place and manage the cars connected to your account.
            </p>
          </div>
          <button onClick={openAddForm} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#e66b3c] px-5 py-3.5 text-sm font-extrabold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-[#cb5428]">
            <span className="text-lg leading-none">＋</span> Add a vehicle
          </button>
        </div>

        {error && !isFormOpen && <p role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="mb-5 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{notice}</p>}

        {isLoading ? (
          <div className="rounded-2xl border border-[#e5ebe9] bg-white px-6 py-16 text-center text-sm font-semibold text-[#697780]">
            <span className="mx-auto mb-3 block h-6 w-6 animate-spin rounded-full border-2 border-[#f4c2ae] border-t-[#e66b3c]" />
            Loading your vehicles...
          </div>
        ) : vehicles.length === 0 ? (
          <section className="rounded-2xl border border-dashed border-[#d7e1dd] bg-white px-6 py-16 text-center shadow-[0_8px_30px_rgba(23,43,53,0.04)]">
            <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-[#fff0e9] text-3xl">🚗</div>
            <h2 className="mt-5 font-['Manrope'] text-xl font-extrabold">No vehicles added yet</h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#7b888e]">
              Add your first vehicle to keep its details ready when you book a service.
            </p>
            <button onClick={openAddForm} className="mt-6 rounded-xl bg-[#e66b3c] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#cb5428]">
              Add your first vehicle
            </button>
          </section>
        ) : (
          <>
            <div className="mb-5 flex items-center justify-between">
              <p className="text-sm font-semibold text-[#697780]">{vehicles.length} {vehicles.length === 1 ? 'vehicle' : 'vehicles'} in your account</p>
              <button onClick={() => void loadVehicles()} className="text-xs font-bold text-[#d95e32] hover:underline">Refresh list</button>
            </div>
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {vehicles.map((vehicle) => (
                <article key={vehicle.id} className="overflow-hidden rounded-2xl border border-[#e5ebe9] bg-white shadow-[0_8px_30px_rgba(23,43,53,0.05)] transition hover:-translate-y-0.5 hover:shadow-lg">
                  <div className="flex items-start justify-between bg-gradient-to-br from-[#173640] to-[#244a54] p-5 text-white">
                    <div className="flex items-center gap-3">
                      <span className="grid h-12 w-12 place-items-center rounded-xl bg-white/10 text-2xl">🚘</span>
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-[1.5px] text-[#c5d5d7]">{vehicle.nickname || 'Your vehicle'}</p>
                        <h2 className="mt-1 font-['Manrope'] text-lg font-extrabold">{vehicle.make} {vehicle.model}</h2>
                      </div>
                    </div>
                    <span className="rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-xs font-extrabold tracking-wider">{vehicle.registration}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-4 p-5">
                    <div>
                      <p className="text-[10px] font-extrabold uppercase tracking-[1.2px] text-[#9aa5a9]">Model year</p>
                      <p className="mt-1 text-sm font-bold text-[#344750]">{vehicle.year ?? 'Not provided'}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-extrabold uppercase tracking-[1.2px] text-[#9aa5a9]">Colour</p>
                      <p className="mt-1 text-sm font-bold text-[#344750]">{vehicle.color || 'Not provided'}</p>
                    </div>
                  </div>
                  <div className="flex gap-2 border-t border-[#edf0f0] p-4">
                    <button onClick={() => openEditForm(vehicle)} className="flex-1 rounded-lg border border-[#dce4e1] px-3 py-2.5 text-sm font-bold text-[#52616a] transition hover:border-[#e66b3c] hover:text-[#d95e32]">
                      Edit details
                    </button>
                    <button onClick={() => void handleDelete(vehicle)} disabled={isDeleting === vehicle.id} className="rounded-lg border border-[#f0d8d2] px-3 py-2.5 text-sm font-bold text-[#b94c35] transition hover:bg-red-50 disabled:opacity-50">
                      {isDeleting === vehicle.id ? 'Removing...' : 'Remove'}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}

        <div className="mt-8 rounded-2xl border border-[#e5ebe9] bg-white p-5 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-extrabold">Your account</h2>
              <p className="mt-1 text-sm text-[#7b888e]">Need to update your contact details?</p>
            </div>
            <Link to="/customer/profile" className="w-fit rounded-lg bg-[#f5f8f7] px-4 py-2.5 text-sm font-bold text-[#52616a] transition hover:bg-[#fff0e9] hover:text-[#d95e32]">
              Go to profile →
            </Link>
          </div>
        </div>
      </main>

      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#10232b]/55 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeForm() }}>
          <section role="dialog" aria-modal="true" aria-labelledby="vehicle-form-title" className="my-auto w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl sm:p-8">
            <div className="flex items-start justify-between gap-4 border-b border-[#edf0f0] pb-5">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-[1.6px] text-[#e66b3c]">{editingVehicle ? 'Update vehicle' : 'New vehicle'}</p>
                <h2 id="vehicle-form-title" className="mt-1 font-['Manrope'] text-2xl font-extrabold">{editingVehicle ? 'Edit your vehicle' : 'Add a vehicle'}</h2>
                <p className="mt-1 text-sm text-[#7b888e]">Enter the vehicle details below.</p>
              </div>
              <button onClick={closeForm} disabled={isSaving} aria-label="Close form" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#f5f8f7] text-lg text-[#697780] hover:bg-[#fff0e9] hover:text-[#d95e32]">×</button>
            </div>

            {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

            <form onSubmit={handleSubmit} className="mt-6 space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="vehicle-make" className="mb-2 block text-sm font-bold text-[#344750]">Make *</label>
                  <input id="vehicle-make" value={form.make} onChange={(event) => setForm((current) => ({ ...current, make: event.target.value }))} required maxLength={100} placeholder="e.g. Toyota" className="w-full rounded-xl border border-[#dce4e1] px-4 py-3 text-sm outline-none focus:border-[#e66b3c] focus:ring-4 focus:ring-[#e66b3c]/10" />
                </div>
                <div>
                  <label htmlFor="vehicle-model" className="mb-2 block text-sm font-bold text-[#344750]">Model *</label>
                  <input id="vehicle-model" value={form.model} onChange={(event) => setForm((current) => ({ ...current, model: event.target.value }))} required maxLength={100} placeholder="e.g. Corolla" className="w-full rounded-xl border border-[#dce4e1] px-4 py-3 text-sm outline-none focus:border-[#e66b3c] focus:ring-4 focus:ring-[#e66b3c]/10" />
                </div>
                <div>
                  <label htmlFor="vehicle-registration" className="mb-2 block text-sm font-bold text-[#344750]">Registration number *</label>
                  <input id="vehicle-registration" value={form.registration} onChange={(event) => setForm((current) => ({ ...current, registration: event.target.value.toUpperCase() }))} required maxLength={30} placeholder="e.g. ABC-123" className="w-full rounded-xl border border-[#dce4e1] px-4 py-3 text-sm uppercase outline-none focus:border-[#e66b3c] focus:ring-4 focus:ring-[#e66b3c]/10" />
                </div>
                <div>
                  <label htmlFor="vehicle-year" className="mb-2 block text-sm font-bold text-[#344750]">Model year</label>
                  <input id="vehicle-year" type="number" min="1886" max={new Date().getFullYear() + 1} value={form.year} onChange={(event) => setForm((current) => ({ ...current, year: event.target.value }))} placeholder="e.g. 2018" className="w-full rounded-xl border border-[#dce4e1] px-4 py-3 text-sm outline-none focus:border-[#e66b3c] focus:ring-4 focus:ring-[#e66b3c]/10" />
                </div>
                <div>
                  <label htmlFor="vehicle-color" className="mb-2 block text-sm font-bold text-[#344750]">Colour</label>
                  <input id="vehicle-color" value={form.color} onChange={(event) => setForm((current) => ({ ...current, color: event.target.value }))} maxLength={50} placeholder="e.g. White" className="w-full rounded-xl border border-[#dce4e1] px-4 py-3 text-sm outline-none focus:border-[#e66b3c] focus:ring-4 focus:ring-[#e66b3c]/10" />
                </div>
                <div>
                  <label htmlFor="vehicle-nickname" className="mb-2 block text-sm font-bold text-[#344750]">Nickname</label>
                  <input id="vehicle-nickname" value={form.nickname} onChange={(event) => setForm((current) => ({ ...current, nickname: event.target.value }))} maxLength={80} placeholder="e.g. Family car" className="w-full rounded-xl border border-[#dce4e1] px-4 py-3 text-sm outline-none focus:border-[#e66b3c] focus:ring-4 focus:ring-[#e66b3c]/10" />
                </div>
              </div>
              <div className="flex flex-col-reverse justify-end gap-3 border-t border-[#edf0f0] pt-5 sm:flex-row">
                <button type="button" onClick={closeForm} disabled={isSaving} className="rounded-xl border border-[#dce4e1] px-5 py-3 text-sm font-bold text-[#52616a] hover:bg-[#f5f8f7] disabled:opacity-50">Cancel</button>
                <button type="submit" disabled={isSaving} className="rounded-xl bg-[#e66b3c] px-6 py-3 text-sm font-extrabold text-white transition hover:bg-[#cb5428] disabled:cursor-not-allowed disabled:opacity-60">
                  {isSaving ? 'Saving...' : editingVehicle ? 'Save changes' : 'Add vehicle'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      <footer className="border-t border-[#e7eceb] bg-white px-5 py-6 text-center text-xs text-[#9aa5a9]">
        © {new Date().getFullYear()} Arctic Auto Clinic · Customer vehicles
      </footer>
    </div>
  )
}

export default CustomerVehicles
