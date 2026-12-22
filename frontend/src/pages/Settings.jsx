import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  Keyboard,
  KeyRound,
  LogIn,
  LogOut,
  Palette,
  RefreshCw,
  Server,
  Trash2,
  UserRound,
} from 'lucide-react'
import { useConnection } from '../lib/useConnection'
import { requestPasswordReset } from '../services/api'
import { resetDemoData } from '../services/demo'
import { cx, initials } from '../lib/format'
import { Avatar, Badge, SectionCard, Spinner, useToast } from '../components/primitives'
import { ThemeCards } from '../components/ThemeSwitcher'

function Row({ label, value, mono = false }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/75 px-5 py-3 last:border-b-0">
      <span className="text-[13px] text-ink-3">{label}</span>
      <span className={cx('text-[13.5px] text-ink-2', mono && 'font-mono text-[12.5px]')}>{value}</span>
    </div>
  )
}

export default function Settings() {
  const { account, isDemo, baseUrl, retry, signOut, api } = useConnection()
  const { hash } = useLocation()
  const { push } = useToast()
  const [testing, setTesting] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [timezone, setTimezone] = useState(account.workspace_timezone || 'UTC')
  const [savingTz, setSavingTz] = useState(false)
  const canEditTimezone = isDemo || account.role === 'owner' || account.role === 'manager'

  useEffect(() => {
    setTimezone(account.workspace_timezone || 'UTC')
  }, [account.workspace_timezone])

  const saveTimezone = async () => {
    const trimmed = timezone.trim()
    if (!trimmed) return
    setSavingTz(true)
    try {
      await api.updateWorkspaceTimezone?.(trimmed)
      push({
        title: 'Timezone updated',
        description: `Commitments now evaluate against ${trimmed}.`,
        tone: 'success',
      })
      if (!isDemo) {
        try { await retry?.() } catch { /* ignore background refresh error */ }
      }
    } catch (error) {
      push({ title: 'Could not update timezone', description: error.message, tone: 'error' })
    } finally {
      setSavingTz(false)
    }
  }

  useEffect(() => {
    if (hash === '#profile') {
      document.getElementById('profile')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [hash])

  const test = async () => {
    setTesting(true)
    try {
      await retry()
      push({ title: 'Workspace connected', description: 'Your session reached the API.', tone: 'success' })
    } catch (error) {
      push({ title: 'Connection check failed', description: error.message, tone: 'error' })
    } finally {
      setTesting(false)
    }
  }

  const sendReset = async () => {
    if (!account.email) return
    setResetting(true)
    try {
      await requestPasswordReset(account.email)
      push({
        title: 'Password reset sent',
        description: `If an account exists for ${account.email}, a reset link has been sent.`,
        tone: 'success',
      })
    } catch (error) {
      push({ title: 'Could not send reset link', description: error.message, tone: 'error' })
    } finally {
      setResetting(false)
    }
  }

  const leave = async () => {
    setSigningOut(true)
    try {
      await signOut()
    } catch (error) {
      push({ title: 'Sign-out failed', description: error.message, tone: 'error' })
      setSigningOut(false)
    }
  }

  const resetDemo = () => {
    resetDemoData()
    push({ title: 'Demo data reset', description: 'Reloading sample workspace…', tone: 'info' })
    setTimeout(() => window.location.reload(), 400)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="font-display text-[26px] leading-tight font-bold tracking-[-0.03em] text-ink">Settings</h1>
        <p className="mt-1 text-[13.5px] text-ink-3">
          User Profile, Workspace details, appearance, connection, and keyboard shortcuts.
        </p>
      </div>

      {/* User Profile */}
      <div id="profile" className="scroll-mt-20">
        <SectionCard
          title="User Profile"
          subtitle={
            isDemo
              ? 'You are exploring DealMind with a local demo identity.'
              : 'Your identity and sign-in actions for this workspace.'
          }
          action={<UserRound className="size-4 text-ink-3" aria-hidden="true" />}
        >
          <div className="flex flex-wrap items-center gap-3.5 px-5 py-4">
            <Avatar name={account.full_name} size={44} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-[15px] font-semibold text-ink">{account.full_name}</p>
                <Badge tone={isDemo ? 'warn' : 'brand'}>
                  <span className="capitalize">{isDemo ? 'Demo preview' : account.role}</span>
                </Badge>
              </div>
              <p className="mt-0.5 truncate text-[13px] text-ink-3">
                {isDemo
                  ? 'Local browser session — no live sign-in or server data.'
                  : account.email}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 border-t border-line bg-inset px-5 py-3.5">
            {isDemo ? (
              <>
                <Link to="/login" className="btn btn-primary h-9 px-3.5 text-[13px]">
                  <LogIn className="size-4" aria-hidden="true" />
                  Sign in to live workspace
                </Link>
                <button type="button" onClick={resetDemo} className="btn btn-ghost h-9 px-3.5 text-[13px]">
                  <Trash2 className="size-4" aria-hidden="true" />
                  Reset demo data
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={sendReset}
                  disabled={resetting || !account.email}
                  className="btn btn-soft h-9 px-3.5 text-[13px]"
                >
                  {resetting ? <Spinner className="size-3.5" /> : <KeyRound className="size-4" aria-hidden="true" />}
                  {resetting ? 'Sending…' : 'Send password reset link'}
                </button>
                <button
                  type="button"
                  onClick={leave}
                  disabled={signingOut}
                  className="btn btn-ghost ml-auto h-9 px-3.5 text-[13px]"
                >
                  {signingOut ? <Spinner className="size-3.5" /> : <LogOut className="size-4" aria-hidden="true" />}
                  {signingOut ? 'Signing out…' : 'Sign out'}
                </button>
              </>
            )}
          </div>
        </SectionCard>
      </div>

      {/* Workspace */}
      <SectionCard
        title="Workspace"
        subtitle="The boundary that owns your Deals, Interactions, and User Profiles."
      >
        <div className="flex items-center gap-3.5 px-5 py-4">
          <span className="flex size-10 items-center justify-center rounded-xl border border-line bg-raised text-[12.5px] font-semibold text-ink-2">
            {initials(account.workspace_name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[14.5px] font-semibold text-ink">{account.workspace_name}</p>
            <p className="text-[12.5px] text-ink-3">{isDemo ? 'Sample data stored in this browser' : 'Private live workspace'}</p>
          </div>
          <Badge tone={isDemo ? 'warn' : 'good'} dot>
            {isDemo ? 'Sample data' : 'Active'}
          </Badge>
        </div>
        <div className="border-t border-line">
          <Row label="Your role" value={<span className="capitalize">{isDemo ? 'Demo preview' : account.role}</span>} />
          <Row label="Data scope" value={isDemo ? 'This browser only (localStorage)' : 'Isolated to this Workspace'} />
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line/75 px-5 py-3">
            <div>
              <label htmlFor="workspace-timezone" className="text-[13px] text-ink-3">
                Workspace timezone
              </label>
              <p className="text-[11.5px] text-ink-3">Used to evaluate overdue Commitments</p>
            </div>
            {canEditTimezone ? (
              <div className="flex items-center gap-2">
                <select
                  id="workspace-timezone"
                  aria-label="Workspace timezone"
                  className="field h-9 py-1 text-[13px]"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                >
                  {[...new Set([
                    timezone,
                    account.workspace_timezone || 'UTC',
                    'UTC',
                    'Asia/Kolkata',
                    'America/New_York',
                    'America/Los_Angeles',
                    'America/Chicago',
                    'Europe/London',
                    'Europe/Berlin',
                    'Asia/Singapore',
                    'Asia/Tokyo',
                    'Australia/Sydney',
                  ])].filter(Boolean).map((tz) => (
                    <option key={tz} value={tz}>{tz}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={saveTimezone}
                  disabled={savingTz}
                  className="btn btn-soft h-9 px-3 text-[13px]"
                >
                  {savingTz ? <Spinner className="size-3.5" /> : 'Save'}
                </button>
              </div>
            ) : (
              <span className="font-mono text-[12.5px] text-ink-2">{account.workspace_timezone || 'UTC'}</span>
            )}
          </div>
        </div>
      </SectionCard>

      {/* Appearance */}
      <SectionCard
        title="Appearance"
        subtitle="Choose a color theme. Saved automatically in this browser."
        action={<Palette className="size-4 text-ink-3" aria-hidden="true" />}
        bodyClassName="p-5"
      >
        <ThemeCards />
      </SectionCard>

      {/* Data & connection */}
      {isDemo ? (
        <SectionCard title="Demo data">
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div className="min-w-0">
              <p className="text-[14px] font-semibold text-ink">Reset sample workspace</p>
              <p className="mt-1 max-w-md text-[13px] leading-relaxed text-ink-3">
                Restores the seeded sample deals, interactions, concerns, and objections. Only affects demo data in
                this browser.
              </p>
            </div>
            <button type="button" onClick={resetDemo} className="btn btn-ghost">
              <Trash2 className="size-4" />
              Reset demo data
            </button>
          </div>
        </SectionCard>
      ) : (
        <SectionCard title="Connection" subtitle="Verify that your signed-in session can reach the DealMind API.">
          <div className="space-y-3 px-5 py-4">
            <div className="flex items-center gap-2.5">
              <Server className="size-4 text-ink-3" aria-hidden="true" />
              <code className="min-w-0 flex-1 truncate rounded-lg border border-line bg-inset px-3 py-1.5 font-mono text-[12.5px] text-ink-2">
                {baseUrl || 'Same origin'}
              </code>
              <button type="button" onClick={test} disabled={testing} className="btn btn-soft h-9 px-3 text-[13px]">
                {testing ? <Spinner className="size-3.5" /> : <RefreshCw className="size-3.5" />}
                Test
              </button>
            </div>
          </div>
        </SectionCard>
      )}

      {/* Keyboard shortcuts */}
      <SectionCard title="Keyboard shortcuts" action={<Keyboard className="size-4 text-ink-3" aria-hidden="true" />}>
        <div className="divide-y divide-line/75">
          {[
            ['Ask DealMind', '⌘J / Ctrl J'],
            ['Search deals', '⌘K / Ctrl K or /'],
            ['Submit interaction', '⌘↵ / Ctrl ↵'],
            ['Close dialogs & drawers', 'Esc'],
          ].map(([label, keys]) => (
            <div key={label} className="flex items-center justify-between px-5 py-3">
              <span className="text-[13.5px] text-ink-2">{label}</span>
              <kbd className="rounded-md border border-line bg-raised px-2 py-0.5 font-mono text-[12px] text-ink-2">
                {keys}
              </kbd>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  )
}
