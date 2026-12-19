import { useEffect, useState } from 'react'
import { ArrowRight, LockKeyhole } from 'lucide-react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import {
  authConfigured,
  getAccount,
  getAuthConfig,
  requestPasswordReset,
  signIn,
  signOut,
  signUp,
  updatePassword,
} from '../services/api'
import { useSession } from '../lib/useConnection'
import { ThemeDropdown } from '../components/ThemeSwitcher'

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand'
const inputClass = `field min-h-11`
const submitClass = `btn btn-primary min-h-11 w-full text-[14px] ${focus}`
const linkButtonClass = `inline-flex min-h-10 items-center rounded text-[13.5px] font-medium text-brand-2 underline underline-offset-4 hover:text-ink ${focus}`

export function AuthFrame({ title, description, children }) {
  return (
    <main className="grid min-h-dvh bg-canvas text-ink lg:grid-cols-2">
      <section className="hairline-grid relative flex flex-col justify-between overflow-hidden border-b border-line bg-surface px-6 py-7 sm:px-10 lg:border-r lg:border-b-0 lg:px-16 lg:py-12">
        <div
          className="pointer-events-none absolute -top-24 -left-24 size-96 rounded-full blur-3xl"
          style={{ backgroundColor: 'var(--dm-brand-glow)' }}
          aria-hidden="true"
        />
        <div className="relative flex items-center justify-between gap-4">
          <Link to="/" className={`inline-flex min-h-11 w-fit items-center gap-2.5 rounded-lg font-display text-[19px] font-bold tracking-[-0.02em] text-ink ${focus}`}>
            <span className="grid size-9 place-items-center rounded-xl border border-brand-border bg-brand-soft text-brand-2" aria-hidden="true">
              <LockKeyhole className="size-4.5" />
            </span>
            DealMind
          </Link>
          <ThemeDropdown className="lg:hidden" />
        </div>
        <div className="relative mt-10 max-w-lg pb-2 lg:mt-0 lg:pb-16">
          <p className="eyebrow text-brand-2">Sales Intelligence</p>
          <p className="mt-3 font-display text-3xl leading-[1.12] font-bold tracking-[-0.03em] text-ink lg:text-5xl">
            Prepare for your next customer conversation.
          </p>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-ink-2 lg:text-[16px]">
            Review your deals, recorded interactions, concerns, objections, and cited meeting briefings in your own private workspace.
          </p>
        </div>
      </section>
      <section className="relative flex items-center justify-center px-6 py-10 sm:px-10 lg:py-16">
        <div className="absolute top-6 right-6 hidden lg:block">
          <ThemeDropdown label />
        </div>
        <div className="w-full max-w-sm">
          <h1 className="font-display text-[28px] font-bold tracking-[-0.025em] text-ink">{title}</h1>
          <p className="mt-2 text-[14px] leading-relaxed text-ink-2">{description}</p>
          {children}
          <Link to="/demo" className={`mt-5 inline-flex min-h-10 items-center rounded text-[13.5px] font-medium text-brand-2 underline underline-offset-4 hover:text-ink ${focus}`}>
            Explore the sample demo →
          </Link>
        </div>
      </section>
    </main>
  )
}

export default function Login({ initialMode = 'signin' }) {
  const { ready, session } = useSession()
  const { state } = useLocation()
  const [mode, setMode] = useState(initialMode)
  const [selfSignup, setSelfSignup] = useState(import.meta.env.VITE_ALLOW_SELF_SIGNUP === 'true')
  const [configLoaded, setConfigLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const from = typeof state?.from === 'string' && /^\/(?!\/)/.test(state.from) ? state.from : '/'

  useEffect(() => {
    let active = true
    getAuthConfig().then((config) => {
      if (!active) return
      setSelfSignup(config.self_signup)
      setConfigLoaded(true)
    })
    return () => {
      active = false
    }
  }, [])

  if (ready && session) return <Navigate to={from} replace />

  const switchMode = (next) => {
    setMode(next)
    setError('')
    setNotice('')
  }

  const submitSignIn = async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await signIn(String(form.get('email')).trim(), String(form.get('password')))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const submitSignUp = async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const password = String(form.get('password'))
    if (password !== String(form.get('confirm'))) {
      setError('The two passwords must match.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { hasSession } = await signUp({
        email: String(form.get('email')).trim(),
        password,
        fullName: String(form.get('full_name') || '').trim(),
        companyName: String(form.get('company_name') || '').trim(),
      })
      if (!hasSession) {
        setNotice('Check your email to confirm your account, then sign in to open your private workspace.')
        setMode('signin')
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const submitReset = async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await requestPasswordReset(String(form.get('email')).trim())
      setNotice('If an account exists for that email, a password reset link has been sent.')
      setMode('signin')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const isSignUp = mode === 'signup' && selfSignup
  const isReset = mode === 'reset'
  const signupBlocked = mode === 'signup' && configLoaded && !selfSignup

  const title = isSignUp ? 'Create account' : isReset ? 'Reset password' : 'Sign in'
  const description = isSignUp
    ? 'Create a DealMind account to get your own private workspace.'
    : isReset
      ? 'Enter your email and we will send you a password reset link.'
      : 'Use the email and password for your DealMind account.'

  return (
    <AuthFrame title={title} description={description}>
      {selfSignup && !isReset && (
        <div className="mt-5 grid grid-cols-2 rounded-xl border border-line bg-inset p-1" role="tablist" aria-label="Account access">
          <button
            type="button"
            role="tab"
            aria-selected={!isSignUp}
            onClick={() => switchMode('signin')}
            className={`min-h-10 rounded-lg px-3 text-[13.5px] font-semibold transition-colors ${focus} ${!isSignUp ? 'bg-brand-soft text-ink shadow-[inset_0_0_0_1px_var(--dm-brand-border)]' : 'text-ink-3 hover:text-ink'}`}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isSignUp}
            onClick={() => switchMode('signup')}
            className={`min-h-10 rounded-lg px-3 text-[13.5px] font-semibold transition-colors ${focus} ${isSignUp ? 'bg-brand-soft text-ink shadow-[inset_0_0_0_1px_var(--dm-brand-border)]' : 'text-ink-3 hover:text-ink'}`}
          >
            Create account
          </button>
        </div>
      )}

      {notice && (
        <p role="status" className="mt-5 rounded-lg border border-good-border bg-good-soft px-3.5 py-3 text-[13.5px] text-good-ink">
          {notice}
        </p>
      )}

      {signupBlocked && (
        <p role="alert" className="mt-5 text-[13.5px] text-bad-ink">
          Public account creation is disabled for this workspace. Sign in with an existing account.
        </p>
      )}

      {isSignUp ? (
        <form className="mt-6 space-y-4" onSubmit={submitSignUp}>
          <label className="block space-y-1.5">
            <span className="text-[13.5px] font-medium text-ink-2">Full name</span>
            <input className={inputClass} name="full_name" type="text" autoComplete="name" maxLength={200} required />
          </label>
          <label className="block space-y-1.5">
            <span className="text-[13.5px] font-medium text-ink-2">Workspace or company name <span className="font-normal text-ink-3">(optional)</span></span>
            <input className={inputClass} name="company_name" type="text" autoComplete="organization" maxLength={200} />
          </label>
          <label className="block space-y-1.5">
            <span className="text-[13.5px] font-medium text-ink-2">Work email</span>
            <input className={inputClass} name="email" type="email" autoComplete="username" required />
          </label>
          <label className="block space-y-1.5">
            <span className="text-[13.5px] font-medium text-ink-2">Password</span>
            <input className={inputClass} name="password" type="password" autoComplete="new-password" minLength={12} required />
          </label>
          <label className="block space-y-1.5">
            <span className="text-[13.5px] font-medium text-ink-2">Confirm password</span>
            <input className={inputClass} name="confirm" type="password" autoComplete="new-password" minLength={12} required />
          </label>
          {(error || !authConfigured) && (
            <p role="alert" className="text-[13.5px] text-bad-ink">{error || 'Workspace sign-in is not configured yet.'}</p>
          )}
          <button className={submitClass} type="submit" disabled={!ready || busy || !authConfigured}>
            {busy ? 'Creating account…' : 'Create account'} <ArrowRight className="size-4" aria-hidden="true" />
          </button>
        </form>
      ) : isReset ? (
        <form className="mt-6 space-y-4" onSubmit={submitReset}>
          <label className="block space-y-1.5">
            <span className="text-[13.5px] font-medium text-ink-2">Work email</span>
            <input className={inputClass} name="email" type="email" autoComplete="username" required />
          </label>
          {(error || !authConfigured) && (
            <p role="alert" className="text-[13.5px] text-bad-ink">{error || 'Workspace sign-in is not configured yet.'}</p>
          )}
          <button className={submitClass} type="submit" disabled={!ready || busy || !authConfigured}>
            {busy ? 'Sending link…' : 'Send reset link'} <ArrowRight className="size-4" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => switchMode('signin')} className={linkButtonClass}>
            Back to sign in
          </button>
        </form>
      ) : (
        <form className="mt-6 space-y-4" onSubmit={submitSignIn}>
          <label className="block space-y-1.5">
            <span className="text-[13.5px] font-medium text-ink-2">Work email</span>
            <input className={inputClass} name="email" type="email" autoComplete="username" required />
          </label>
          <label className="block space-y-1.5">
            <span className="text-[13.5px] font-medium text-ink-2">Password</span>
            <input className={inputClass} name="password" type="password" autoComplete="current-password" required />
          </label>
          {(error || !authConfigured) && (
            <p role="alert" className="text-[13.5px] text-bad-ink">{error || 'Workspace sign-in is not configured yet.'}</p>
          )}
          <button className={submitClass} type="submit" disabled={!ready || busy || !authConfigured}>
            {busy ? 'Signing in…' : 'Sign in'} <ArrowRight className="size-4" aria-hidden="true" />
          </button>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button type="button" onClick={() => switchMode('reset')} className={linkButtonClass}>
              Forgot password?
            </button>
            {selfSignup && (
              <button type="button" onClick={() => switchMode('signup')} className={linkButtonClass}>
                Create account
              </button>
            )}
          </div>
        </form>
      )}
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
      {!ready && <p role="status" className="mt-5 text-[14px] text-ink-2">Checking your setup link…</p>}
      {ready && !valid && (
        <p role="alert" className="mt-5 text-[14px] text-bad-ink">
          This setup link has expired or is incomplete. Request a new link from the sign-in page or ask your workspace owner.
        </p>
      )}
      {valid && (
        <form className="mt-7 space-y-4" onSubmit={submit}>
          <label className="block space-y-1.5">
            <span className="text-[13.5px] font-medium text-ink-2">New password</span>
            <input className={inputClass} name="password" type="password" autoComplete="new-password" minLength={12} required />
          </label>
          <label className="block space-y-1.5">
            <span className="text-[13.5px] font-medium text-ink-2">Confirm password</span>
            <input className={inputClass} name="confirm" type="password" autoComplete="new-password" minLength={12} required />
          </label>
          {error && <p role="alert" className="text-[13.5px] text-bad-ink">{error}</p>}
          <button className={submitClass} type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save password'}
          </button>
        </form>
      )}
    </AuthFrame>
  )
}
