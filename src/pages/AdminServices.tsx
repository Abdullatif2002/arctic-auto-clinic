import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'

interface Service {
  id: number
  name: string
  description: string
  price: string | number
  duration_minutes: number
  is_active: boolean
  created_at: string
  updated_at: string
}

interface ServiceForm {
  name: string
  description: string
  price: string
  duration_minutes: string
}

const emptyForm: ServiceForm = {
  name: '',
  description: '',
  price: '',
  duration_minutes: '',
}

const API = `${(import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '')}/api`

function AdminServices() {
  const navigate = useNavigate()
  const [services, setServices] = useState<Service[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingService, setEditingService] = useState<Service | null>(null)
  const [form, setForm] = useState<ServiceForm>(emptyForm)

  const adminInfo = JSON.parse(
    sessionStorage.getItem('adminInfo') || '{}',
  )

  const handleLogout = useCallback(() => {
    sessionStorage.removeItem('adminToken')
    sessionStorage.removeItem('adminInfo')
    navigate('/admin/login', { replace: true })
  }, [navigate])

  const fetchServices = useCallback(async () => {
    try {
      setLoading(true)
      setError('')
      const response = await fetch(`${API}/services`)
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || 'Unable to load services.')
      }

      setServices(data.services)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchServices()
  }, [fetchServices])

  const openAddForm = () => {
    setEditingService(null)
    setForm(emptyForm)
    setError('')
    setSuccess('')
    setIsFormOpen(true)
  }

  const openEditForm = (service: Service) => {
    setEditingService(service)
    setForm({
      name: service.name,
      description: service.description,
      price: String(service.price),
      duration_minutes: String(service.duration_minutes),
    })
    setError('')
    setSuccess('')
    setIsFormOpen(true)
  }

  const closeForm = () => {
    if (saving) return
    setIsFormOpen(false)
    setEditingService(null)
    setForm(emptyForm)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const token = sessionStorage.getItem('adminToken')

    if (!token) {
      handleLogout()
      return
    }

    const price = Number(form.price)
    const duration = Number(form.duration_minutes)

    if (!Number.isFinite(price) || price < 0 || !Number.isInteger(duration) || duration <= 0) {
      setError('Enter a valid price and a duration greater than zero.')
      return
    }

    try {
      setSaving(true)
      setError('')
      setSuccess('')

      const isEditing = editingService !== null
      const response = await fetch(
        isEditing
          ? `${API}/services/${editingService.id}`
          : `${API}/services`,
        {
          method: isEditing ? 'PUT' : 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            name: form.name.trim(),
            description: form.description.trim(),
            price,
            duration_minutes: duration,
          }),
        },
      )

      if (response.status === 401) {
        handleLogout()
        return
      }

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.message || 'Unable to save service.')
      }

      setSuccess(data.message || (isEditing ? 'Service updated.' : 'Service created.'))
      setIsFormOpen(false)
      setEditingService(null)
      setForm(emptyForm)
      await fetchServices()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (service: Service) => {
    if (!window.confirm(`Are you sure you want to deactivate "${service.name}"?`)) {
      return
    }

    const token = sessionStorage.getItem('adminToken')
    if (!token) {
      handleLogout()
      return
    }

    try {
      setError('')
      setSuccess('')
      const response = await fetch(
        `${API}/services/${service.id}`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      )

      if (response.status === 401) {
        handleLogout()
        return
      }

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.message || 'Unable to delete service.')
      }

      setSuccess(`${service.name} was deactivated successfully.`)
      await fetchServices()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    }
  }

  const filteredServices = services.filter((service) => {
    const query = searchTerm.toLowerCase().trim()
    return (
      service.name.toLowerCase().includes(query) ||
      service.description.toLowerCase().includes(query)
    )
  })

  const formatPrice = (price: string | number) =>
    `€${Number(price).toFixed(2)}`

  return (
    <div className="min-h-screen bg-[#f5f7fa] text-[#172b35] md:flex">
      <aside className="flex w-full flex-col bg-[#172b35] text-white md:min-h-screen md:w-[250px] md:shrink-0">
        <div className="border-b border-white/10 px-7 py-7">
          <h1 className="font-['Manrope'] text-2xl font-extrabold">
            Arctic<span className="text-[#e66b3c]">Auto</span>
          </h1>
          <p className="mt-1 text-xs text-gray-400">Management System</p>
        </div>

        <nav className="flex gap-2 overflow-x-auto p-4 md:flex-1 md:flex-col">
          <a href="/admin" className="flex shrink-0 items-center gap-3 rounded-lg px-4 py-3 text-sm text-gray-300 transition hover:bg-white/10">
            <span>▦</span> Dashboard
          </a>
          <a href="/admin/bookings" className="flex shrink-0 items-center gap-3 rounded-lg px-4 py-3 text-sm text-gray-300 transition hover:bg-white/10">
            <span>📋</span> Bookings
          </a>
          <a href="/admin/services" className="flex shrink-0 items-center gap-3 rounded-lg bg-[#e66b3c] px-4 py-3 text-sm font-semibold">
            <span>🔧</span> Services
          </a>
          <a href="/" className="flex shrink-0 items-center gap-3 rounded-lg px-4 py-3 text-sm text-gray-300 transition hover:bg-white/10">
            <span>🌐</span> Visit Website
          </a>
          <button
            onClick={handleLogout}
            className="flex shrink-0 items-center gap-3 rounded-lg px-4 py-3 text-left text-sm text-gray-300 transition hover:bg-red-500/20 hover:text-white"
          >
            <span>↪</span> Logout
          </button>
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
            <h2 className="mt-2 font-['Manrope'] text-3xl font-extrabold">Services</h2>
            <p className="mt-2 text-sm text-gray-500">
              Create and manage the services offered by Arctic Auto Clinic.
            </p>
          </div>
          <button
            onClick={openAddForm}
            className="rounded-lg bg-[#e66b3c] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#cb5428]"
          >
            + Add New Service
          </button>
        </header>

        <section className="mb-6 grid gap-4 sm:grid-cols-2">
          <article className="rounded-xl border border-gray-100 bg-white p-5 shadow-sm">
            <p className="text-sm font-medium text-gray-500">Active Services</p>
            <p className="mt-2 text-3xl font-extrabold">{services.length}</p>
          </article>
          <article className="rounded-xl border border-gray-100 bg-white p-5 shadow-sm">
            <p className="text-sm font-medium text-gray-500">Average Service Price</p>
            <p className="mt-2 text-3xl font-extrabold">
              {services.length
                ? formatPrice(services.reduce((total, service) => total + Number(service.price), 0) / services.length)
                : '€0.00'}
            </p>
          </article>
        </section>

        {success && (
          <div role="status" className="mb-5 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-700">
            {success}
          </div>
        )}
        {error && !isFormOpen && (
          <div role="alert" className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <section className="overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-100 px-6 py-5">
            <div>
              <h3 className="text-lg font-bold">All Active Services</h3>
              <p className="mt-1 text-sm text-gray-500">
                Showing {filteredServices.length} of {services.length} services
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="search"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Search services..."
                aria-label="Search services"
                className="w-full rounded-lg border border-gray-200 px-4 py-2.5 text-sm outline-none transition focus:border-[#e66b3c] focus:ring-2 focus:ring-orange-100 sm:w-64"
              />
              <button
                onClick={() => void fetchServices()}
                disabled={loading}
                className="rounded-lg border border-gray-200 px-4 py-2.5 text-sm font-semibold transition hover:bg-gray-50 disabled:opacity-50"
              >
                ↻ Refresh
              </button>
            </div>
          </div>

          {loading ? (
            <div className="p-12 text-center text-gray-500">Loading services...</div>
          ) : filteredServices.length === 0 ? (
            <div className="p-12 text-center text-gray-500">
              {searchTerm ? 'No services match your search.' : 'No active services found. Add your first service.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[850px] text-left text-sm">
                <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                  <tr>
                    <th className="px-6 py-4">Service</th>
                    <th className="px-6 py-4">Description</th>
                    <th className="px-6 py-4">Price</th>
                    <th className="px-6 py-4">Duration</th>
                    <th className="px-6 py-4">Status</th>
                    <th className="px-6 py-4">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredServices.map((service) => (
                    <tr key={service.id} className="transition hover:bg-gray-50">
                      <td className="px-6 py-5 font-semibold">{service.name}</td>
                      <td className="max-w-sm px-6 py-5 text-gray-600">{service.description}</td>
                      <td className="whitespace-nowrap px-6 py-5 font-semibold">{formatPrice(service.price)}</td>
                      <td className="whitespace-nowrap px-6 py-5">{service.duration_minutes} min</td>
                      <td className="px-6 py-5">
                        <span className="rounded-full bg-green-100 px-3 py-1.5 text-xs font-bold text-green-700">Active</span>
                      </td>
                      <td className="px-6 py-5">
                        <div className="flex gap-2">
                          <button
                            onClick={() => openEditForm(service)}
                            className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold transition hover:border-[#e66b3c] hover:text-[#e66b3c]"
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => void handleDelete(service)}
                            className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 transition hover:bg-red-50"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {isFormOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) closeForm()
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="service-form-title"
              className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-gray-100 px-6 py-5">
                <div>
                  <h3 id="service-form-title" className="text-xl font-bold">
                    {editingService ? 'Edit Service' : 'Add New Service'}
                  </h3>
                  <p className="mt-1 text-sm text-gray-500">
                    Enter the service details below.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeForm}
                  disabled={saving}
                  aria-label="Close form"
                  className="rounded-lg px-3 py-2 text-2xl text-gray-500 hover:bg-gray-100 disabled:opacity-50"
                >
                  ×
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-5 p-6">
                {error && (
                  <div role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
                    {error}
                  </div>
                )}
                <div>
                  <label htmlFor="service-name" className="mb-2 block text-sm font-semibold">Service Name *</label>
                  <input
                    id="service-name"
                    required
                    maxLength={150}
                    value={form.name}
                    onChange={(event) => setForm({ ...form, name: event.target.value })}
                    placeholder="e.g. Oil Change"
                    className="w-full rounded-lg border border-gray-200 px-4 py-3 text-sm outline-none focus:border-[#e66b3c] focus:ring-2 focus:ring-orange-100"
                  />
                </div>
                <div>
                  <label htmlFor="service-description" className="mb-2 block text-sm font-semibold">Description *</label>
                  <textarea
                    id="service-description"
                    required
                    rows={3}
                    value={form.description}
                    onChange={(event) => setForm({ ...form, description: event.target.value })}
                    placeholder="Describe what this service includes..."
                    className="w-full resize-y rounded-lg border border-gray-200 px-4 py-3 text-sm outline-none focus:border-[#e66b3c] focus:ring-2 focus:ring-orange-100"
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="service-price" className="mb-2 block text-sm font-semibold">Price (€) *</label>
                    <input
                      id="service-price"
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={form.price}
                      onChange={(event) => setForm({ ...form, price: event.target.value })}
                      placeholder="89.00"
                      className="w-full rounded-lg border border-gray-200 px-4 py-3 text-sm outline-none focus:border-[#e66b3c] focus:ring-2 focus:ring-orange-100"
                    />
                  </div>
                  <div>
                    <label htmlFor="service-duration" className="mb-2 block text-sm font-semibold">Duration (minutes) *</label>
                    <input
                      id="service-duration"
                      type="number"
                      min="1"
                      step="1"
                      required
                      value={form.duration_minutes}
                      onChange={(event) => setForm({ ...form, duration_minutes: event.target.value })}
                      placeholder="60"
                      className="w-full rounded-lg border border-gray-200 px-4 py-3 text-sm outline-none focus:border-[#e66b3c] focus:ring-2 focus:ring-orange-100"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-3 border-t border-gray-100 pt-5">
                  <button
                    type="button"
                    onClick={closeForm}
                    disabled={saving}
                    className="rounded-lg border border-gray-200 px-5 py-3 text-sm font-semibold hover:bg-gray-50 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-lg bg-[#e66b3c] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#cb5428] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {saving ? 'Saving...' : editingService ? 'Save Changes' : 'Create Service'}
                  </button>
                </div>
              </form>
            </section>
          </div>
        )}

        <footer className="mt-8 text-center text-xs text-gray-400">
          © {new Date().getFullYear()} Arctic Auto Clinic. Admin Panel.
        </footer>
      </main>
    </div>
  )
}

export default AdminServices
