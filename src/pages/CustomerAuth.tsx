import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000'

type AuthResponse = {
  success: boolean
  message?: string
  token?: string
}

function CustomerAuth() {
  const location = useLocation()
  const navigate = useNavigate()
  const isRegister = location.pathname.endsWith('/register')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setIsSubmitting(true)

    const endpoint = isRegister ? '/api/customers/register' : '/api/customers/login'
    const payload = isRegister
      ? { name: name.trim(), email: email.trim(), phone: phone.trim(), password }
      : { email: email.trim(), password }

    try {
      const response = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const result = (await response.json()) as AuthResponse

      if (!response.ok || !result.token) {
        throw new Error(result.message || 'Unable to continue. Please try again.')
      }

      localStorage.setItem('customerToken', result.token)
      navigate('/', { replace: true })
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Something went wrong.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f5f8f7] px-5 py-12">
      <section className="w-full max-w-[480px] rounded-2xl border border-[#e7eceb] bg-white p-8 shadow-xl max-sm:p-6">
        <Link to="/" className="font-['Manrope'] text-2xl font-extrabold tracking-tight text-[#172b35]">
          Arctic<span className="text-[#e66b3c]">Auto</span>
        </Link>
        <p className="mt-8 text-[11px] font-extrabold tracking-[2px] text-[#e66b3c]">
          CUSTOMER ACCOUNT
        </p>
        <h1 className="mt-2 font-['Manrope'] text-3xl font-extrabold tracking-tight text-[#172b35]">
          {isRegister ? 'Create your account' : 'Welcome back'}
        </h1>
        <p className="mt-3 text-sm leading-6 text-[#697780]">
          {isRegister
            ? 'Create an account to manage your profile and vehicle services.'
            : 'Sign in to manage your profile and vehicle services.'}
        </p>

        <form onSubmit={handleSubmit} className="mt-8 space-y-5">
          {isRegister && (
            <>
              <div>
                <label htmlFor="customer-name" className="mb-2 block text-sm font-bold text-[#172b35]">Full name</label>
                <input id="customer-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={150} autoComplete="name" className="w-full rounded-lg border border-[#d9e0df] px-4 py-3 text-sm outline-none focus:border-[#e66b3c] focus:ring-4 focus:ring-[#e66b3c]/10" placeholder="Your full name" />
              </div>
              <div>
                <label htmlFor="customer-phone" className="mb-2 block text-sm font-bold text-[#172b35]">Phone number</label>
                <input id="customer-phone" type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} required maxLength={30} autoComplete="tel" className="w-full rounded-lg border border-[#d9e0df] px-4 py-3 text-sm outline-none focus:border-[#e66b3c] focus:ring-4 focus:ring-[#e66b3c]/10" placeholder="Your phone number" />
              </div>
            </>
          )}
          <div>
            <label htmlFor="customer-email" className="mb-2 block text-sm font-bold text-[#172b35]">Email address</label>
            <input id="customer-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={150} autoComplete="email" className="w-full rounded-lg border border-[#d9e0df] px-4 py-3 text-sm outline-none focus:border-[#e66b3c] focus:ring-4 focus:ring-[#e66b3c]/10" placeholder="you@example.com" />
          </div>
          <div>
            <label htmlFor="customer-password" className="mb-2 block text-sm font-bold text-[#172b35]">Password</label>
            <input id="customer-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={isRegister ? 8 : 1} maxLength={128} autoComplete={isRegister ? 'new-password' : 'current-password'} className="w-full rounded-lg border border-[#d9e0df] px-4 py-3 text-sm outline-none focus:border-[#e66b3c] focus:ring-4 focus:ring-[#e66b3c]/10" placeholder={isRegister ? 'At least 8 characters' : 'Your password'} />
          </div>

          {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

          <button type="submit" disabled={isSubmitting} className="w-full rounded-lg bg-[#e66b3c] px-5 py-3.5 text-sm font-bold text-white transition hover:bg-[#cb5428] disabled:cursor-not-allowed disabled:opacity-60">
            {isSubmitting ? 'Please wait...' : isRegister ? 'Create account' : 'Sign in'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-[#697780]">
          {isRegister ? 'Already have an account? ' : "Don't have an account? "}
          <Link to={isRegister ? '/customer/login' : '/customer/register'} className="font-bold text-[#d95e32] hover:underline">
            {isRegister ? 'Sign in' : 'Create one'}
          </Link>
        </p>
        <Link to="/" className="mt-5 block text-center text-sm text-[#697780] hover:text-[#e66b3c]">← Back to home</Link>
      </section>
    </main>
  )
}

export default CustomerAuth
