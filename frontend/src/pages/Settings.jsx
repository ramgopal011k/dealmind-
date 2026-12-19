import { useState } from 'react'
import {
  BellOff,
  Check,
  CircleAlert,
  Database,
  Keyboard,
  RefreshCw,
  Server,
  Trash2,
  Users,
} from 'lucide-react'
import { useConnection } from '../lib/useConnection'
import { resetDemoData } from '../services/demo'
import { cx, initials } from '../lib/format'
import { Badge, SectionCard, Spinner, useToast } from '../components/primitives'

function Row({ label, value, mono = false }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 px-4 py-2.5 last:border-b-0">
      <span className="text-[11.5px] text-ink-3">{label}</span>
      <span className={cx('text-[12px] text-ink-2', mono && 'font-mono text-[11px]')}>{value}</span>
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
    <div className="mx-auto max-w-3xl space-y-3">
      <div>
        <h1 className="text-[20px] font-semibold tracking-[-0.025em] text-ink">Settings</h1>
        <p className="mt-0.5 text-[12px] text-ink-3">
          Workspace, data source and keyboard shortcuts. Account editing is not part of this build.
        </p>
      </div>

      <SectionCard title="Workspace">
        <div className="flex items-center gap-3 px-4 py-3">
          <span className="flex size-9 items-center justify-center rounded-lg border border-line bg-[#15181c] text-[11px] font-semibold text-ink-2">
            {initials(account.workspace_name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-medium text-ink">{account.workspace_name}</p>
            <p className="text-[11px] text-ink-3">{isDemo ? 'Sample data' : 'Private workspace'}</p>
          </div>
          <Badge tone="brand"><span className="capitalize">{account.role}</span></Badge>
        </div>
        <div className="border-t border-line">
          {!isDemo && <Row label="Signed in as" value={`${account.full_name} · ${account.email}`} />}
        </div>
      </SectionCard>

      {!isDemo && <SectionCard title="Backend connection">
        <div className="space-y-3 px-4 py-3">
          <div className="flex items-center gap-2">
            <Server className="size-3.5 text-ink-3" />
            <code className="min-w-0 flex-1 truncate rounded border border-line bg-[#0a0c0e] px-2 py-1 font-mono text-[11px] text-ink-2">
              {baseUrl || 'Same origin'}
            </code>
            <button type="button" onClick={test} disabled={testing} className="btn btn-soft h-7 px-2 text-[11px]">
              {testing ? <Spinner className="size-3" /> : <RefreshCw className="size-3" />}
              Test
            </button>
          </div>

        </div>
      </SectionCard>}

      {isDemo && <SectionCard title="Demo data">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-ink">Reset sample workspace</p>
            <p className="mt-0.5 max-w-md text-[11px] leading-relaxed text-ink-3">
              Restores the seeded Acme Technologies deal, interactions, concerns and objections. Only affects
              demo data in this browser — the backend is never touched.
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
            <Trash2 className="size-3.5" />
            Reset demo data
          </button>
        </div>
      </SectionCard>}

      <SectionCard title="Not implemented yet">
        <ul className="divide-y divide-line/70">
          {[
            { icon: BellOff, label: 'Notifications & alerts', detail: 'Endpoint not defined. The bell shows an honest empty state.' },
            { icon: Users, label: 'Team management', detail: 'Invites, roles and seat billing are out of scope for this build.' },
            { icon: Database, label: 'Editable deal fields', detail: 'Deal values and stages are set at creation; editing needs PATCH /api/deals/:id.' },
            { icon: CircleAlert, label: 'Objection resolution', detail: 'Resolving an objection needs a PATCH endpoint; status is read-only today.' },
          ].map(({ icon: Icon, label, detail }) => (
            <li key={label} className="flex items-start gap-2.5 px-4 py-2.5">
              <Icon className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
              <div>
                <p className="text-[12px] text-ink-2">{label}</p>
                <p className="mt-0.5 text-[11px] text-ink-3">{detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </SectionCard>

      <SectionCard title="Keyboard shortcuts" action={<Keyboard className="size-3.5 text-ink-3" />}>
        <div className="divide-y divide-line/70">
          {[
            ['Search deals', '⌘K / Ctrl K or /'],
            ['Submit interaction', '⌘↵ / Ctrl ↵'],
            ['Close dialogs', 'Esc'],
          ].map(([label, keys]) => (
            <div key={label} className="flex items-center justify-between px-4 py-2">
              <span className="text-[11.5px] text-ink-2">{label}</span>
              <kbd className="rounded border border-line bg-[#14171b] px-1.5 py-0.5 font-mono text-[10px] text-ink-3">
                {keys}
              </kbd>
            </div>
          ))}
        </div>
      </SectionCard>

      <p className="flex items-center gap-1.5 px-1 pb-2 text-[10.5px] text-ink-3">
        <Check className="size-3" />
        DealMind frontend · React + Vite + Tailwind · API contract in docs/API_CONTRACT.md
      </p>
    </div>
  )
}
