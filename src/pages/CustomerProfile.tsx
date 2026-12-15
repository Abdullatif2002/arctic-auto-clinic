import { useEffect, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000'
const MAX_IMAGE_SIZE = 5 * 1024 * 1024
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

type Customer = {
  id: number
  name: string
  email: string
  phone: string
  profile_picture_url: string | null
  created_at?: string
  updated_at?: string
}

type ApiResponse = {
  success: boolean
  message?: string
  customer?: Customer
}

function CustomerProfile() {
  const navigate = useNavigate()
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [isDeletingPicture, setIsDeletingPicture] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  function getToken() {
    return localStorage.getItem('customerToken')
  }

  async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const token = getToken()
    if (!token) {
      navigate('/customer/login', { replace: true })
      throw new Error('Please sign in to continue.')
    }

    const response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        Authorization: `Bearer ${token}`,
      },
    })
    const result = (await response.json()) as T & { message?: string }
    if (response.status === 401) {
      localStorage.removeItem('customerToken')
      navigate('/customer/login', { replace: true })
      throw new Error('Your session has expired. Please sign in again.')
    }
    if (!response.ok) throw new Error(result.message || 'Request failed. Please try again.')
    return result
  }

  useEffect(() => {
    let isActive = true
    async function loadProfile() {
      try {
        const result = await request<ApiResponse>('/api/customers/me')
        if (isActive && result.customer) {
          setCustomer(result.customer)
          setName(result.customer.name)
          setPhone(result.customer.phone || '')
        }
      } catch (loadError) {
        if (isActive) setError(loadError instanceof Error ? loadError.message : 'Unable to load your profile.')
      } finally {
        if (isActive) setIsLoading(false)
      }
    }
    void loadProfile()
    return () => { isActive = false }
  }, [])

  async function handleProfileSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    setIsSaving(true)
    try {
      const result = await request<ApiResponse>('/api/customers/me', {
        method: 'PATCH',
        body: JSON.stringify({ name: name.trim(), phone: phone.trim() }),
      })
      if (result.customer) setCustomer(result.customer)
      setNotice(result.message || 'Profile updated successfully.')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to update your profile.')
    } finally {
      setIsSaving(false)
    }
  }

  async function handlePictureChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError('')
    setNotice('')
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setError('Choose a JPG, PNG or WebP image.')
      return
    }
    if (file.size > MAX_IMAGE_SIZE) {
      setError('The image must be 5 MB or smaller.')
      return
    }

    setIsUploading(true)
    try {
      const imageBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : ''
          const encoded = dataUrl.split(',')[1]
          if (!encoded) reject(new Error('Could not read the selected image.'))
          else resolve(encoded)
        }
        reader.onerror = () => reject(new Error('Could not read the selected image.'))
        reader.readAsDataURL(file)
      })
      const result = await request<ApiResponse>('/api/customers/me/profile-picture', {
        method: 'POST',
        body: JSON.stringify({ mimeType: file.type, imageBase64 }),
      })
      if (result.customer) setCustomer(result.customer)
      setNotice(result.message || 'Profile picture uploaded successfully.')
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Unable to upload the image.')
    } finally {
      setIsUploading(false)
    }
  }

  async function handlePictureDelete() {
    if (!window.confirm('Remove your current profile picture?')) return
    setError('')
    setNotice('')
    setIsDeletingPicture(true)
    try {
      const result = await request<ApiResponse>('/api/customers/me/profile-picture', { method: 'DELETE' })
      if (result.customer) setCustomer(result.customer)
      setNotice(result.message || 'Profile picture removed successfully.')
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Unable to remove the image.')
    } finally {
      setIsDeletingPicture(false)
    }
  }

  function handleLogout() {
    localStorage.removeItem('customerToken')
    navigate('/', { replace: true })
  }

  const pictureUrl = customer?.profile_picture_url ? `${API_BASE}${customer.profile_picture_url}` : ''
  const initials = customer?.name?.trim().charAt(0).toUpperCase() || 'C'
  const memberSince = customer?.created_at
    ? new Date(customer.created_at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    : 'Customer account'

  if (isLoading) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f5f8f7] text-sm font-semibold text-[#52616a]">
        <div className="flex items-center gap-3 rounded-2xl border border-[#e7eceb] bg-white px-6 py-5 shadow-sm">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#f4c2ae] border-t-[#e66b3c]" />
          Loading your account...
        </div>
      </main>
    )
  }

  return (
    <div className="min-h-screen bg-[#f5f8f7] text-[#172b35]">
      <header className="sticky top-0 z-30 border-b border-[#e7eceb] bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Link to="/" className="font-['Manrope'] text-2xl font-extrabold tracking-tight">
            Arctic<span className="text-[#e66b3c]">Auto</span>
          </Link>
          <div className="flex items-center gap-3">
            <Link to="/customer/vehicles" className="rounded-lg bg-[#fff0e9] px-3 py-2 text-sm font-bold text-[#d95e32] transition hover:bg-[#ffe4d8]">
              🚗 My Vehicles
            </Link>
            <Link to="/" className="hidden rounded-lg px-3 py-2 text-sm font-semibold text-[#697780] transition hover:bg-[#f5f8f7] hover:text-[#172b35] sm:inline-flex">
              ← Back to homepage
            </Link>
            <button onClick={handleLogout} className="rounded-lg border border-[#d9e0df] px-4 py-2.5 text-sm font-bold transition hover:border-[#e66b3c] hover:text-[#d95e32]">
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-12">
        <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <div className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[2px] text-[#e66b3c]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#e66b3c]" />
              Customer account
            </div>
            <h1 className="font-['Manrope'] text-3xl font-extrabold tracking-[-1.3px] sm:text-4xl">Your profile</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-[#697780]">
              Keep your personal details up to date so we can take better care of your vehicle.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#697780]">
            <span className="rounded-full bg-[#e8f5ee] px-3 py-1.5 text-[#26734d]">● Account active</span>
            <span className="rounded-full border border-[#e1e8e6] bg-white px-3 py-1.5">Customer #{customer?.id}</span>
          </div>
        </div>

        {error && <p role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="mb-5 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{notice}</p>}

        <div className="grid items-start gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
          <aside className="space-y-6">
            <section className="overflow-hidden rounded-2xl border border-[#e5ebe9] bg-white shadow-[0_8px_30px_rgba(23,43,53,0.05)]">
              <div className="h-24 bg-gradient-to-r from-[#173640] via-[#244a54] to-[#e66b3c]" />
              <div className="px-6 pb-6">
                <div className="-mt-12 flex items-end justify-between">
                  <div className="grid h-24 w-24 place-items-center overflow-hidden rounded-2xl border-4 border-white bg-[#fff0e9] text-3xl font-extrabold text-[#d95e32] shadow-md">
                    {pictureUrl ? <img src={pictureUrl} alt="Customer profile" className="h-full w-full object-cover" /> : initials}
                  </div>
                  <span className="mb-1 rounded-full border border-[#e7eceb] bg-white px-3 py-1.5 text-[11px] font-bold text-[#697780]">ID #{customer?.id}</span>
                </div>
                <h2 className="mt-4 break-words font-['Manrope'] text-xl font-extrabold">{customer?.name}</h2>
                <p className="mt-1 break-all text-sm text-[#7b888e]">{customer?.email}</p>
                <div className="mt-5 grid grid-cols-2 gap-3 border-t border-[#edf0f0] pt-5">
                  <div>
                    <p className="text-[10px] font-extrabold uppercase tracking-[1.4px] text-[#9aa5a9]">Member since</p>
                    <p className="mt-1 text-sm font-bold text-[#344750]">{memberSince}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-extrabold uppercase tracking-[1.4px] text-[#9aa5a9]">Profile</p>
                    <p className="mt-1 text-sm font-bold text-[#26734d]">Personal account</p>
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-[#e5ebe9] bg-white p-6 shadow-[0_8px_30px_rgba(23,43,53,0.05)]">
              <div className="flex items-center justify-between">
                <h2 className="font-extrabold">Profile photo</h2>
                <span className="text-lg">◎</span>
              </div>
              <p className="mt-2 text-sm leading-6 text-[#7b888e]">Add a clear photo to make your account easy to recognise.</p>
              <label className={`mt-5 flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#e66b3c] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#cb5428] ${isUploading ? 'pointer-events-none opacity-60' : ''}`}>
                <span>{isUploading ? 'Uploading photo...' : pictureUrl ? '↻  Change photo' : '＋  Upload photo'}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePictureChange} disabled={isUploading} className="sr-only" />
              </label>
              {pictureUrl && (
                <button onClick={handlePictureDelete} disabled={isDeletingPicture} className="mt-2 w-full rounded-xl border border-[#e7eceb] px-4 py-3 text-sm font-bold text-[#697780] transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-60">
                  {isDeletingPicture ? 'Removing photo...' : 'Remove photo'}
                </button>
              )}
              <p className="mt-3 text-center text-[11px] text-[#9aa5a9]">JPG, PNG or WebP · Up to 5 MB</p>
            </section>
          </aside>

          <section className="rounded-2xl border border-[#e5ebe9] bg-white p-6 shadow-[0_8px_30px_rgba(23,43,53,0.05)] sm:p-8">
            <div className="flex flex-col justify-between gap-3 border-b border-[#edf0f0] pb-6 sm:flex-row sm:items-center">
              <div>
                <div className="flex items-center gap-2">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#fff0e9] text-lg text-[#d95e32]">♙</span>
                  <h2 className="font-['Manrope'] text-xl font-extrabold">Personal information</h2>
                </div>
                <p className="mt-2 text-sm text-[#7b888e]">Update the contact details associated with your account.</p>
              </div>
              <span className="w-fit rounded-full bg-[#f5f8f7] px-3 py-1.5 text-[11px] font-bold text-[#697780]">ACCOUNT DETAILS</span>
            </div>

            <form onSubmit={handleProfileSave} className="mt-7 space-y-6">
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="profile-name" className="mb-2 block text-sm font-bold text-[#344750]">Full name</label>
                  <input id="profile-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={150} autoComplete="name" className="w-full rounded-xl border border-[#dce4e1] bg-white px-4 py-3.5 text-sm outline-none transition placeholder:text-[#a3adaf] focus:border-[#e66b3c] focus:ring-4 focus:ring-[#e66b3c]/10" placeholder="Enter your full name" />
                </div>
                <div>
                  <label htmlFor="profile-phone" className="mb-2 block text-sm font-bold text-[#344750]">Phone number</label>
                  <input id="profile-phone" type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} required maxLength={30} autoComplete="tel" className="w-full rounded-xl border border-[#dce4e1] bg-white px-4 py-3.5 text-sm outline-none transition placeholder:text-[#a3adaf] focus:border-[#e66b3c] focus:ring-4 focus:ring-[#e66b3c]/10" placeholder="+358..." />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="profile-email" className="mb-2 block text-sm font-bold text-[#344750]">Email address</label>
                  <input id="profile-email" type="email" value={customer?.email || ''} readOnly className="w-full cursor-not-allowed rounded-xl border border-[#e7eceb] bg-[#f7f9f8] px-4 py-3.5 text-sm text-[#7b888e]" />
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-[#9aa5a9]"><span>ⓘ</span> Email address is linked to your login and cannot be changed here.</p>
                </div>
              </div>

              <div className="flex flex-col-reverse justify-between gap-3 border-t border-[#edf0f0] pt-6 sm:flex-row sm:items-center">
                <p className="text-xs text-[#9aa5a9]">Please make sure your phone number is correct.</p>
                <button type="submit" disabled={isSaving || !customer} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#e66b3c] px-6 py-3.5 text-sm font-extrabold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-[#cb5428] disabled:cursor-not-allowed disabled:opacity-60">
                  {isSaving ? 'Saving changes...' : 'Save changes  →'}
                </button>
              </div>
            </form>
          </section>
        </div>
      </main>
      <footer className="border-t border-[#e7eceb] bg-white px-5 py-6 text-center text-xs text-[#9aa5a9]">
        © {new Date().getFullYear()} Arctic Auto Clinic · Customer account
      </footer>
    </div>
  )
}

export default CustomerProfile
