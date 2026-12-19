import { useState } from 'react'
import { ArrowRight, LockKeyhole } from 'lucide-react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { authConfigured, getAccount, signIn, signOut, updatePassword } from '../services/api'
import { useSession } from '../lib/useConnection'

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#c6bdff]'
const inputClass = `min-h-11 w-full rounded-md border border-[#696d82] bg-[#12141a] px-3 text-[#f3f2fb] ${focus}`
const submitClass = `flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-[#c6bdff] px-4 font-semibold text-[#1b1035] hover:bg-[#d7d0ff] disabled:opacity-70 ${focus}`

export function AuthFrame({ title, description, children }) {
  return (
    <main className="grid min-h-dvh bg-[#0b0c10] text-[#f3f2fb] lg:grid-cols-2">
      <section className="flex flex-col justify-between border-b border-[#3c3756] bg-[#17132b] px-6 py-6 sm:px-10 lg:border-r lg:border-b-0 lg:px-16 lg:py-12">
        <Link to="/" className={`inline-flex min-h-11 w-fit items-center gap-2 rounded text-lg font-semibold ${focus}`}>
          <span className="grid size-8 place-items-center rounded-md bg-[#c6bdff] text-[#1b1035]" aria-hidden="true">
            <LockKeyhole className="size-4" />
          </span>
          DealMind
        </Link>
        <div className="mt-8 max-w-lg pb-2 lg:mt-0 lg:pb-16">
          <p className="text-sm font-medium text-[#c6bdff]">Sales Intelligence</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight lg:text-5xl">Prepare for your next customer conversation.</p>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-[#d5d1e5] lg:text-base">Review your deals, customer notes, and meeting briefings in your company workspace.</p>
        </div>
      </section>
      <section className="flex items-center justify-center px-6 py-10 sm:px-10 lg:py-16">
        <div className="w-full max-w-sm">
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-[#c7c9d7]">{description}</p>
          {children}
          <Link to="/demo" className={`mt-4 inline-flex min-h-11 items-center rounded text-sm font-medium text-[#d1c8ff] underline underline-offset-4 ${focus}`}>
            Explore the sample demo
          </Link>
        </div>
      </section>
    </main>
  )
}

export default function Login() {
  const { ready, session } = useSession()
  const { state } = useLocation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const from = typeof state?.from === 'string' && /^\/(?!\/)/.test(state.from) ? state.from : '/'

  if (ready && session) return <Navigate to={from} replace />

  const submit = async (event) => {
    event.preventDefault()
    const credentials = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      await signIn(String(credentials.get('email')).trim(), String(credentials.get('password')))
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthFrame title="Sign in" description="Use the email and password for your DealMind account.">
      <form className="mt-7 space-y-4" onSubmit={submit}>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Work email</span>
          <input className={inputClass} name="email" type="email" autoComplete="username" required />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Password</span>
          <input className={inputClass} name="password" type="password" autoComplete="current-password" required />
        </label>
        {(error || !authConfigured) && (
          <p role="alert" className="text-sm text-[#ffb9c2]">{error || 'Workspace sign-in is not configured yet.'}</p>
        )}
        <button className={submitClass} type="submit" disabled={!ready || busy || !authConfigured}>
          {busy ? 'Signing in…' : 'Sign in'} <ArrowRight className="size-4" aria-hidden="true" />
        </button>
      </form>
    </AuthFrame>
  )
}

export function ResetPassword() {
  const { ready, session, recovery } = useSession()
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const valid = ready && session && recovery

  const submit = async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const password = String(form.get('password'))
    if (password !== form.get('confirm')) {
      setError('The two passwords must match.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await getAccount(session.user.id)
      await updatePassword(password)
      await signOut()
      setSaved(true)
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  if (saved) return <Navigate to="/login" replace />

  return (
    <AuthFrame title="Set your password" description="Choose a password for your DealMind workspace.">
      {!ready && <p role="status" className="mt-5">Checking your setup link…</p>}
      {ready && !valid && <p role="alert" className="mt-5 text-[#ffb9c2]">This setup link has expired or is incomplete. Ask your workspace owner for a new link.</p>}
      {valid && (
        <form className="mt-7 space-y-4" onSubmit={submit}>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">New password</span>
            <input className={inputClass} name="password" type="password" autoComplete="new-password" minLength={12} required />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Confirm password</span>
            <input className={inputClass} name="confirm" type="password" autoComplete="new-password" minLength={12} required />
          </label>
          {error && <p role="alert" className="text-sm text-[#ffb9c2]">{error}</p>}
          <button className={submitClass} type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
        </form>
      )}
    </AuthFrame>
  )
}
