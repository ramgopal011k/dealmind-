import { useState } from 'react'
import {
  BellOff,
  Check,
  CircleAlert,
  Database,
  Keyboard,
  Palette,
  RefreshCw,
  Server,
  Trash2,
  Users,
} from 'lucide-react'
import { useConnection } from '../lib/useConnection'
import { resetDemoData } from '../services/demo'
import { cx, initials } from '../lib/format'
import { Badge, SectionCard, Spinner, useToast } from '../components/primitives'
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
  const { account, isDemo, baseUrl, retry } = useConnection()
  const { push } = useToast()
  const [testing, setTesting] = useState(false)

  const test = async () => {
    setTesting(true)
    try {
      await retry()
      push({ title: 'Workspace connected', description: 'Your account could reach the API.', tone: 'success' })
    } catch (error) {
      push({ title: 'Connection check failed', description: error.message, tone: 'error' })
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="font-display text-[26px] leading-tight font-bold tracking-[-0.03em] text-ink">Settings</h1>
        <p className="mt-1 text-[13.5px] text-ink-3">
          Appearance, workspace details, data source, and keyboard shortcuts.
        </p>
      </div>

      <SectionCard
        title="Appearance"
        subtitle="Choose a color theme. Saved automatically in this browser."
        action={<Palette className="size-4 text-ink-3" aria-hidden="true" />}
        bodyClassName="p-5"
      >
        <ThemeCards />
      </SectionCard>

      <SectionCard title="Workspace">
        <div className="flex items-center gap-3.5 px-5 py-4">
          <span className="flex size-10 items-center justify-center rounded-xl border border-line bg-raised text-[12.5px] font-semibold text-ink-2">
            {initials(account.workspace_name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[14.5px] font-semibold text-ink">{account.workspace_name}</p>
            <p className="text-[12.5px] text-ink-3">{isDemo ? 'Sample data' : 'Private workspace'}</p>
          </div>
          <Badge tone="brand">
            <span className="capitalize">{account.role}</span>
          </Badge>
        </div>
        {!isDemo && (
          <div className="border-t border-line">
            <Row label="Signed in as" value={`${account.full_name} · ${account.email}`} />
          </div>
        )}
      </SectionCard>

      {!isDemo && (
        <SectionCard title="Backend connection">
          <div className="space-y-3 px-5 py-4">
            <div className="flex items-center gap-2.5">
              <Server className="size-4 text-ink-3" />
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

      {isDemo && (
        <SectionCard title="Demo data">
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div className="min-w-0">
              <p className="text-[14px] font-semibold text-ink">Reset sample workspace</p>
              <p className="mt-1 max-w-md text-[13px] leading-relaxed text-ink-3">
                Restores the seeded sample deals, interactions, concerns, and objections. Only affects demo data in
                this browser.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                resetDemoData()
                push({ title: 'Demo data reset', description: 'Reloading sample workspace…', tone: 'info' })
                setTimeout(() => window.location.reload(), 400)
              }}
              className="btn btn-ghost"
            >
              <Trash2 className="size-4" />
              Reset demo data
            </button>
          </div>
        </SectionCard>
      )}

      <SectionCard title="Not implemented yet">
        <ul className="divide-y divide-line/75">
          {[
            { icon: BellOff, label: 'Notifications & alerts', detail: 'Endpoint not defined. The bell shows an empty state.' },
            { icon: Users, label: 'Team management', detail: 'Invites, roles, and seat billing are not wired in this build.' },
            { icon: Database, label: 'Editable deal fields', detail: 'Deal values and stages are set at creation; editing needs PATCH /api/deals/:id.' },
            { icon: CircleAlert, label: 'Objection resolution', detail: 'Resolving an objection needs a PATCH endpoint; status is read-only today.' },
          ].map(({ icon: Icon, label, detail }) => (
            <li key={label} className="flex items-start gap-3 px-5 py-3.5">
              <Icon className="mt-0.5 size-4 shrink-0 text-ink-3" />
              <div>
                <p className="text-[13.5px] font-medium text-ink">{label}</p>
                <p className="mt-0.5 text-[12.5px] text-ink-3">{detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </SectionCard>

      <SectionCard title="Keyboard shortcuts" action={<Keyboard className="size-4 text-ink-3" />}>
        <div className="divide-y divide-line/75">
          {[
            ['Search deals', '⌘K / Ctrl K or /'],
            ['Submit interaction', '⌘↵ / Ctrl ↵'],
            ['Close dialogs & menus', 'Esc'],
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

      <p className="flex items-center gap-2 px-1 pb-2 text-[12.5px] text-ink-3">
        <Check className="size-3.5" />
        DealMind frontend · React + Vite + Tailwind · API contract in docs/API_CONTRACT.md
      </p>
    </div>
  )
}
