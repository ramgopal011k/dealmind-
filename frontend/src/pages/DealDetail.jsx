import { useCallback, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Building2,
  CalendarClock,
  CircleAlert,
  CircleCheck,
  CircleDot,
  Globe,
  MapPin,
  MessageSquarePlus,
  ShieldAlert,
  Sparkles,
  UserRound,
  Users,
} from 'lucide-react'
import { useAsync } from '../lib/useAsync'
import { useConnection } from '../lib/useConnection'
import {
  cx,
  formatCompact,
  formatCurrency,
  formatDate,
  formatRelative,
  severityTone,
  stageTone,
  statusTone,
} from '../lib/format'
import { Badge, EmptyState, ErrorState, Skeleton } from '../components/primitives'
import { CiteChip } from '../components/Cite'
import BriefingPanel from '../components/Briefing'
import Timeline from '../components/Timeline'
import AskPanel from '../components/AskPanel'

const SEV_DOT = {
  critical: 'bg-bad',
  high: 'bg-[#fb9aa6]',
  medium: 'bg-warn',
  low: 'bg-ink-3',
}

function HeaderSkeleton() {
  return (
    <div className="card p-5">
      <div className="flex items-start gap-3">
        <Skeleton className="size-11 rounded-lg" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-5 w-52" />
          <Skeleton className="h-3 w-72" />
        </div>
        <Skeleton className="h-8 w-28" />
      </div>
      <Skeleton className="mt-4 h-3 w-full max-w-2xl" />
      <div className="mt-5 grid grid-cols-2 gap-3 border-t border-line pt-4 sm:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-9" />
        ))}
      </div>
    </div>
  )
}

function Stat({ label, value, hint, tone = 'neutral' }) {
  return (
    <div className="min-w-0">
      <p className="eyebrow">{label}</p>
      <p
        className={cx(
          'num mt-1 truncate text-[15px] font-semibold',
          tone === 'bad' ? 'text-[#fb9aa6]' : tone === 'good' ? 'text-[#6ee7b7]' : 'text-ink',
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 truncate text-[10px] text-ink-3">{hint}</p>}
    </div>
  )
}

function ConcernsCard({ concerns, onCite }) {
  const open = concerns.filter((c) => c.status === 'open').length
  return (
    <section className="card flex flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="size-3.5 text-[#fb9aa6]" />
          <h2 className="text-[12.5px] font-semibold text-ink">Customer concerns</h2>
          <span className="rounded border border-line bg-[#14171b] px-1.5 py-px font-mono text-[10px] text-ink-3">
            {open} open
          </span>
        </div>
      </header>
      {concerns.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          title="No concerns extracted"
          description="Concerns appear here once interactions mention risks, blockers or compliance requirements."
        />
      ) : (
        <ul className="divide-y divide-line/70">
          {concerns.map((c) => (
            <li key={c.id} className="px-4 py-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2">
                  <span className={cx('mt-1.5 size-1.5 shrink-0 rounded-full', SEV_DOT[c.severity] ?? 'bg-ink-3')} />
                  <div className="min-w-0">
                    <p className="text-[12px] font-medium text-ink">{c.label}</p>
                    {c.detail && <p className="mt-0.5 text-[11px] leading-relaxed text-ink-3">{c.detail}</p>}
                  </div>
                </div>
                <Badge tone={severityTone(c.severity)}>{c.severity}</Badge>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-3.5">
                {c.raisedAt && <span className="text-[9.5px] text-ink-3">raised {formatDate(c.raisedAt)}</span>}
                {(c.sourceInteractionIds ?? []).map((id) => (
                  <CiteChip key={id} id={id} onClick={onCite} />
                ))}
                {c.status !== 'open' && <Badge tone="good">resolved</Badge>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function ObjectionsCard({ objections, onCite }) {
  const sorted = [...objections].sort((a, b) => (a.status === 'open' ? -1 : 1) - (b.status === 'open' ? -1 : 1))
  const open = objections.filter((o) => o.status === 'open').length
  return (
    <section className="card flex flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <CircleAlert className="size-3.5 text-[#f7c46c]" />
          <h2 className="text-[12.5px] font-semibold text-ink">Objections</h2>
          <span className="rounded border border-line bg-[#14171b] px-1.5 py-px font-mono text-[10px] text-ink-3">
            {open} unresolved
          </span>
        </div>
      </header>
      {sorted.length === 0 ? (
        <EmptyState
          icon={CircleCheck}
          title="No objections on record"
          description="Objections raised in calls and emails are tracked here until they are resolved."
        />
      ) : (
        <ul className="divide-y divide-line/70">
          {sorted.map((o) => {
            const isOpen = o.status === 'open'
            return (
              <li key={o.id} className="px-4 py-2.5">
                <div className="flex items-start gap-2">
                  {isOpen ? (
                    <CircleDot className="mt-0.5 size-3.5 shrink-0 text-[#fb9aa6]" />
                  ) : (
                    <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-[#6ee7b7]" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p
                      className={cx(
                        'text-[12px] leading-snug',
                        isOpen ? 'text-ink' : 'text-ink-3 line-through decoration-[#3a4048]',
                      )}
                    >
                      {o.label}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {isOpen ? <Badge tone="bad">unresolved</Badge> : <Badge tone="good">resolved</Badge>}
                      {o.owner && <span className="text-[9.5px] text-ink-3">owner {o.owner}</span>}
                      {(o.sourceInteractionIds ?? []).map((id) => (
                        <CiteChip key={id} id={id} onClick={onCite} />
                      ))}
                    </div>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

export default function DealDetail() {
  const { id } = useParams()
  return <DealWorkspace key={id} id={id} />
}

function DealWorkspace({ id }) {
  const { isDemo, mode, path, api: { generateBriefing, getDeal } } = useConnection()
  const { status, data: deal, error, reload } = useAsync(() => getDeal(id), [id, mode])
  const [briefing, setBriefing] = useState({ status: 'idle', data: null, error: null })
  const [highlight, setHighlight] = useState({ id: null, key: 0 })
  const [question, setQuestion] = useState(null)

  const cite = useCallback((interactionId) => {
    setHighlight({ id: interactionId, key: Date.now() })
    document.getElementById('timeline')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  const ask = useCallback((text) => {
    if (!text) return
    setQuestion({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text })
    document.getElementById('ask-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  const generate = useCallback(async () => {
    setBriefing((b) => ({ status: 'loading', data: b.data, error: null }))
    try {
      const data = await generateBriefing(id)
      setBriefing({ status: 'success', data, error: null })
    } catch (err) {
      setBriefing({ status: 'error', data: null, error: err })
    }
  }, [id, generateBriefing])

  const onSaved = useCallback(
    (saved) => {
      reload()
      if (saved?.id) {
        setTimeout(() => setHighlight({ id: saved.id, key: Date.now() }), 350)
      }
    },
    [reload],
  )

  if (status === 'error' && error?.status === 404) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <div className="card">
          <EmptyState
            icon={Building2}
            title="Deal not found"
            description="This deal does not exist in the current workspace, or the backend has not seeded it yet."
            action={
              <Link to={path('/deals')} className="btn btn-primary">
                Back to deals
              </Link>
            }
          />
        </div>
      </div>
    )
  }

  if (status === 'loading' && !deal) {
    return (
      <div className="mx-auto max-w-[1440px] space-y-3">
        <Skeleton className="h-4 w-24" />
        <HeaderSkeleton />
        <div className="grid gap-3 xl:grid-cols-12">
          <div className="space-y-3 xl:col-span-8">
            <Skeleton className="h-64" />
            <Skeleton className="h-72" />
          </div>
          <Skeleton className="h-[420px] xl:col-span-4" />
        </div>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <div className="card">
          <ErrorState
            title="Could not load this deal"
            message={error?.message || 'The backend did not respond.'}
            onRetry={reload}
          />
        </div>
      </div>
    )
  }

  const interactions = deal.interactions ?? []
  const concerns = deal.concerns ?? []
  const objections = deal.objections ?? []
  const openObjections = objections.filter((o) => o.status === 'open').length
  const synced = interactions.filter((i) => i.memoryStatus === 'synced').length
  const health = deal.healthScore
  const healthKnown = typeof health === 'number'
  const healthTone = healthKnown ? (health >= 70 ? 'bg-good' : health >= 45 ? 'bg-warn' : 'bg-bad') : 'bg-ink-3'

  return (
    <div className="mx-auto max-w-[1440px] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={path('/deals')}
          className="inline-flex items-center gap-1.5 text-[11.5px] text-ink-3 transition-colors hover:text-ink"
        >
          <ArrowLeft className="size-3.5" />
          Deals
        </Link>
        <div className="flex items-center gap-1.5">
          {isDemo && (
            <span className="rounded border border-[#4a3a17] bg-[#1c1709] px-1.5 py-px text-[9.5px] font-semibold tracking-wide text-[#f7c46c] uppercase">
              Sample data
            </span>
          )}
          <span className="text-[10.5px] text-ink-3">Deal {deal.id}</span>
        </div>
      </div>

      {/* header */}
      <header className="card overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-4 px-4 py-4 lg:px-5">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-line bg-[#15181c] text-[13px] font-semibold text-ink-2">
              {deal.company.slice(0, 2).toUpperCase()}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="text-[20px] leading-tight font-semibold tracking-[-0.025em] text-ink">
                  {deal.company}
                </h1>
                <Badge tone={stageTone(deal.stage)}>{deal.stage}</Badge>
                <Badge tone={statusTone(deal.status)} dot>
                  {deal.status}
                </Badge>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-3">
                {deal.industry && deal.industry !== '—' && (
                  <span className="flex items-center gap-1">
                    <Building2 className="size-3" />
                    {deal.industry}
                  </span>
                )}
                {deal.location && deal.location !== '—' && (
                  <span className="flex items-center gap-1">
                    <MapPin className="size-3" />
                    {deal.location}
                  </span>
                )}
                {deal.employees && deal.employees !== '—' && (
                  <span className="flex items-center gap-1">
                    <Users className="size-3" />
                    {deal.employees}
                  </span>
                )}
                {deal.website && (
                  <span className="flex items-center gap-1">
                    <Globe className="size-3" />
                    {deal.website}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1.5">
            <p className="eyebrow">Deal value</p>
            <p className="num text-[22px] leading-none font-semibold tracking-[-0.03em] text-ink">
              {formatCurrency(deal.value, deal.currency)}
            </p>
            <div className="flex items-center gap-1.5 text-[10.5px] text-ink-3">
              <UserRound className="size-3" />
              {deal.owner}
            </div>
          </div>
        </div>

        {deal.summary && (
          <p className="border-t border-line px-4 py-2.5 text-[12px] leading-relaxed text-ink-2 lg:px-5">
            {deal.summary}
          </p>
        )}

        <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line px-4 py-3 sm:grid-cols-3 lg:grid-cols-5 lg:px-5">
          <div className="min-w-0">
            <p className="eyebrow">Deal health</p>
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-1.5 w-14 overflow-hidden rounded-full bg-[#1a1e23]">
                <div
                  className={cx('h-full rounded-full', healthTone)}
                  style={{ width: `${healthKnown ? Math.min(100, Math.max(4, health)) : 0}%` }}
                />
              </div>
              <span className="num text-[12px] font-medium text-ink">{healthKnown ? health : '—'}</span>
            </div>
            <p className="mt-0.5 text-[10px] text-ink-3">{healthKnown ? 'of 100' : 'not scored yet'}</p>
          </div>
          <Stat label="Interactions" value={interactions.length} hint={`${synced} synced to memory`} />
          <Stat
            label="Open concerns"
            value={concerns.filter((c) => c.status === 'open').length}
            hint={`${concerns.length} tracked`}
            tone={concerns.some((c) => c.status === 'open') ? 'bad' : 'good'}
          />
          <Stat
            label="Open objections"
            value={openObjections}
            hint={`${objections.length} total`}
            tone={openObjections ? 'bad' : 'good'}
          />
          <Stat
            label="Last interaction"
            value={formatRelative(deal.lastInteractionAt)}
            hint={deal.lastInteractionAt ? formatDate(deal.lastInteractionAt) : 'None recorded'}
          />
        </div>
      </header>

      {/* body */}
      <div className="grid gap-3 xl:grid-cols-12">
        <div className="min-w-0 space-y-3 xl:col-span-8">
          <BriefingPanel
            deal={{ ...deal, interactions }}
            briefing={briefing.data}
            status={briefing.status}
            error={briefing.error}
            onGenerate={generate}
            onAsk={ask}
            onCite={cite}
          />

          <div id="timeline" className="scroll-mt-20">
            <Timeline
              dealId={deal.id}
              interactions={interactions}
              highlightId={highlight.id}
              highlightKey={highlight.key}
              onSaved={onSaved}
            />
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <ConcernsCard concerns={concerns} onCite={cite} />
            <ObjectionsCard objections={objections} onCite={cite} />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[10.5px] text-ink-3">
            <span className="flex items-center gap-1.5">
              <CalendarClock className="size-3" />
              Created {formatDate(deal.createdAt)} · {interactions.length} interactions ·{' '}
              {formatCompact(deal.value, deal.currency)} pipeline
            </span>
            <button
              type="button"
              onClick={() => {
                document.getElementById('timeline')?.scrollIntoView({ behavior: 'smooth' })
                setTimeout(() => document.querySelector('#timeline textarea')?.focus(), 400)
              }}
              className="inline-flex items-center gap-1 text-ink-2 hover:text-ink"
            >
              <MessageSquarePlus className="size-3" />
              Log another interaction
            </button>
          </div>
        </div>

        <div className="min-w-0 xl:col-span-4">
          <div id="ask-panel" className="scroll-mt-20">
            <AskPanel
              dealId={deal.id}
              company={deal.company}
              interactionCount={interactions.length}
              suggestedQuestions={briefing.data?.suggestedQuestions ?? []}
              question={question}
              onQuestionHandled={() => setQuestion(null)}
              onCite={cite}
            />
          </div>
        </div>
      </div>

      <p className="flex items-center gap-1.5 px-1 text-[10.5px] text-ink-3">
        <Sparkles className="size-3" />
        Briefings and answers are generated from recorded interactions and cite their sources. Confirm with the
        customer before acting.
      </p>
    </div>
  )
}
