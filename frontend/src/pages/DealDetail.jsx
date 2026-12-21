import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Building2,
  CalendarClock,
  CircleAlert,
  CircleCheck,
  CircleDot,
  FileText,
  Globe,
  MapPin,
  MessageSquare,
  MessageSquarePlus,
  ShieldAlert,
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
import { Quote } from '../components/Quote'
import { HealthRingGauge } from '../components/Charts'
import BriefingPanel from '../components/Briefing'
import Timeline from '../components/Timeline'
import AskPanel from '../components/AskPanel'

const SEV_DOT = {
  critical: 'bg-bad',
  high: 'bg-bad',
  medium: 'bg-warn',
  low: 'bg-ink-3',
}

function HeaderSkeleton() {
  return (
    <div className="card p-6">
      <div className="flex items-start gap-4">
        <Skeleton className="size-12 rounded-xl" />
        <div className="flex-1 space-y-2.5">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-3.5 w-80" />
        </div>
        <Skeleton className="h-10 w-32" />
      </div>
      <Skeleton className="mt-5 h-3.5 w-full max-w-2xl" />
      <div className="mt-5 grid grid-cols-2 gap-4 border-t border-line pt-4 sm:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-12" />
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
          'num mt-1.5 truncate text-[18px] leading-tight font-semibold',
          tone === 'bad' ? 'text-bad-ink' : tone === 'good' ? 'text-good-ink' : 'text-ink',
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 truncate text-[12px] text-ink-3">{hint}</p>}
    </div>
  )
}

function ConcernsCard({ concerns, interactionMap, onCite }) {
  const open = concerns.filter((c) => c.status === 'open').length
  return (
    <section className="card flex flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <div className="flex items-center gap-2">
          <ShieldAlert className="size-4 text-bad-ink" />
          <h2 className="font-display text-[15px] font-semibold text-ink">Concerns</h2>
          <span className="num rounded-md border border-line bg-raised px-2 py-0.5 text-[11.5px] text-ink-3">
            {open} open
          </span>
        </div>
      </header>
      {concerns.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          title="No concerns extracted"
          description="Concerns appear here once interactions mention risks, blockers, or compliance requirements."
        />
      ) : (
        <ul className="divide-y divide-line/75">
          {concerns.map((c) => (
            <li key={c.id} className="px-5 py-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-2.5">
                  <span className={cx('mt-2 size-2 shrink-0 rounded-full', SEV_DOT[c.severity] ?? 'bg-ink-3')} />
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-ink">{c.label}</p>
                    {c.detail && <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{c.detail}</p>}
                  </div>
                </div>
                <Badge tone={severityTone(c.severity)}>{c.severity}</Badge>
              </div>
              {c.quote && (
                <div className="mt-2 pl-4.5">
                  <Quote
                    quote={c.quote}
                    interactionId={c.sourceInteractionIds?.[0]}
                    interaction={interactionMap?.get(c.sourceInteractionIds?.[0])}
                    onClick={onCite}
                  />
                </div>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2 pl-4.5">
                {c.raisedAt && <span className="text-[12px] text-ink-3">raised {formatDate(c.raisedAt)}</span>}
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

function ObjectionsCard({ objections, interactionMap, onCite }) {
  const sorted = [...objections].sort((a, b) => (a.status === 'open' ? -1 : 1) - (b.status === 'open' ? -1 : 1))
  const open = objections.filter((o) => o.status === 'open').length
  return (
    <section className="card flex flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <div className="flex items-center gap-2">
          <CircleAlert className="size-4 text-warn-ink" />
          <h2 className="font-display text-[15px] font-semibold text-ink">Objections</h2>
          <span className="num rounded-md border border-line bg-raised px-2 py-0.5 text-[11.5px] text-ink-3">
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
        <ul className="divide-y divide-line/75">
          {sorted.map((o) => {
            const isOpen = o.status === 'open'
            return (
              <li key={o.id} className="px-5 py-3.5">
                <div className="flex items-start gap-2.5">
                  {isOpen ? (
                    <CircleDot className="mt-0.5 size-4 shrink-0 text-bad-ink" />
                  ) : (
                    <CircleCheck className="mt-0.5 size-4 shrink-0 text-good-ink" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p
                      className={cx(
                        'text-[13.5px] leading-snug',
                        isOpen ? 'font-medium text-ink' : 'text-ink-3 line-through',
                      )}
                    >
                      {o.label}
                    </p>
                    {o.quote && (
                      <Quote
                        className="mt-2"
                        quote={o.quote}
                        interactionId={o.sourceInteractionIds?.[0]}
                        interaction={interactionMap?.get(o.sourceInteractionIds?.[0])}
                        onClick={onCite}
                      />
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {isOpen ? <Badge tone="bad">unresolved</Badge> : <Badge tone="good">resolved</Badge>}
                      {o.owner && <span className="text-[12px] text-ink-3">owner {o.owner}</span>}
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
  const { isDemo, mode, path, api: { getBrief, generateBriefing, getDeal } } = useConnection()
  const location = useLocation()
  const navigate = useNavigate()
  const { status, data: deal, error, reload } = useAsync(() => getDeal(id), [id, mode])
  const [briefing, setBriefing] = useState({ status: 'idle', data: null, error: null })
  const [highlight, setHighlight] = useState({ id: null, key: 0 })
  const [question, setQuestion] = useState(null)

  const loadBrief = useCallback(async () => {
    setBriefing((b) => ({ status: b.data ? 'success' : 'loading', data: b.data, error: null }))
    try {
      const data = await getBrief(id)
      setBriefing({ status: 'success', data, error: null })
    } catch (err) {
      setBriefing((b) => ({ status: b.data ? 'success' : 'error', data: b.data, error: err }))
    }
  }, [id, getBrief])

  useEffect(() => {
    let active = true
    setBriefing({ status: 'loading', data: null, error: null })
    getBrief(id)
      .then((data) => {
        if (!active) return
        setBriefing({ status: 'success', data, error: null })
      })
      .catch((err) => {
        if (!active) return
        setBriefing({ status: 'error', data: null, error: err })
      })
    return () => {
      active = false
    }
  }, [id, mode, getBrief])

  useEffect(() => {
    const onBriefUpdated = (event) => {
      if (event.detail?.dealId === id && event.detail?.brief) {
        setBriefing({ status: 'success', data: event.detail.brief, error: null })
      }
    }
    window.addEventListener('dealmind:brief-updated', onBriefUpdated)
    return () => window.removeEventListener('dealmind:brief-updated', onBriefUpdated)
  }, [id])

  const cite = useCallback((interactionId) => {
    setHighlight({ id: interactionId, key: Date.now() })
    document.getElementById('timeline')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  useEffect(() => {
    const citeId = location.state?.citeId
    if (!citeId || !deal) return
    const timer = setTimeout(() => {
      setHighlight({ id: citeId, key: location.state?.citeKey ?? Date.now() })
      document.getElementById('timeline')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      const nextState = { ...location.state }
      delete nextState.citeId
      delete nextState.citeKey
      navigate(`${location.pathname}${location.search}${location.hash}`, {
        replace: true,
        state: Object.keys(nextState).length ? nextState : null,
      })
    }, 120)
    return () => clearTimeout(timer)
  }, [location, navigate, deal])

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
      window.dispatchEvent(new CustomEvent('dealmind:brief-updated', { detail: { dealId: id, brief: data } }))
    } catch (err) {
      setBriefing((b) => ({ status: b.data ? 'success' : 'error', data: b.data, error: err }))
    }
  }, [id, generateBriefing])

  const onSaved = useCallback(
    (saved) => {
      reload()
      loadBrief()
      if (saved?.id) {
        setTimeout(() => setHighlight({ id: saved.id, key: Date.now() }), 350)
      }
    },
    [reload, loadBrief],
  )

  if (status === 'error' && error?.status === 404) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <div className="card">
          <EmptyState
            icon={Building2}
            title="Deal not found"
            description="This deal does not exist in the current workspace, or it has not been seeded yet."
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
      <div className="mx-auto max-w-[1440px] space-y-4">
        <Skeleton className="h-5 w-24" />
        <HeaderSkeleton />
        <div className="grid gap-4 xl:grid-cols-12">
          <div className="space-y-4 xl:col-span-8">
            <Skeleton className="h-64" />
            <Skeleton className="h-72" />
          </div>
          <Skeleton className="h-[460px] xl:col-span-4" />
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
  const interactionMap = new Map(interactions.map((item) => [item.id, item]))
  const concerns = deal.concerns ?? []
  const objections = deal.objections ?? []
  const openObjections = objections.filter((o) => o.status === 'open').length
  const synced = interactions.filter((i) => i.memoryStatus === 'synced').length
  const notConfigured = interactions.filter((i) => i.memoryStatus === 'not_configured').length
  const externalTotal = interactions.length - notConfigured
  const health = deal.healthScore
  const healthKnown = typeof health === 'number'

  return (
    <div className="mx-auto max-w-[1440px] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={path('/deals')}
          className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink-3 transition-colors hover:text-ink"
        >
          <ArrowLeft className="size-4" />
          Deals
        </Link>
        {isDemo && <span className="sample-tag">Sample data</span>}
      </div>

      {/* header */}
      <header className="card overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-5 px-5 py-5 lg:px-6">
          <div className="flex min-w-0 items-start gap-3.5">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-line bg-raised font-display text-[15px] font-bold text-ink-2">
              {deal.company.slice(0, 2).toUpperCase()}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-[26px] leading-tight font-bold tracking-[-0.025em] text-ink">
                  {deal.company}
                </h1>
                <Badge tone={stageTone(deal.stage)}>{deal.stage}</Badge>
                <Badge tone={statusTone(deal.status)} dot>
                  {deal.status}
                </Badge>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-3">
                {deal.industry && deal.industry !== '—' && (
                  <span className="flex items-center gap-1.5">
                    <Building2 className="size-3.5" />
                    {deal.industry}
                  </span>
                )}
                {deal.location && deal.location !== '—' && (
                  <span className="flex items-center gap-1.5">
                    <MapPin className="size-3.5" />
                    {deal.location}
                  </span>
                )}
                {deal.employees && deal.employees !== '—' && (
                  <span className="flex items-center gap-1.5">
                    <Users className="size-3.5" />
                    {deal.employees}
                  </span>
                )}
                {deal.website && (
                  <span className="flex items-center gap-1.5">
                    <Globe className="size-3.5" />
                    {deal.website}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col items-start gap-1 sm:items-end">
            <p className="eyebrow">Deal value</p>
            <p className="num font-display text-[26px] leading-none font-bold tracking-[-0.03em] text-ink">
              {formatCurrency(deal.value, deal.currency)}
            </p>
            <div className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-ink-3">
              <UserRound className="size-3.5" />
              {deal.owner}
            </div>
          </div>
        </div>

        {deal.summary && (
          <p className="border-t border-line px-5 py-3 text-[13.5px] leading-relaxed text-ink-2 lg:px-6">
            {deal.summary}
          </p>
        )}

        <div className="grid grid-cols-2 items-center gap-x-5 gap-y-4 border-t border-line px-5 py-4 sm:grid-cols-3 lg:grid-cols-5 lg:px-6">
          <div className="flex items-center gap-3">
            <HealthRingGauge score={healthKnown ? health : null} size={58} />
            <div className="min-w-0">
              <p className="eyebrow">Health</p>
              <p className="mt-0.5 text-[13px] font-medium text-ink-2">
                {healthKnown ? (health >= 70 ? 'Healthy' : health >= 45 ? 'Watch' : 'At risk') : 'Unscored'}
              </p>
              <p className="text-[12px] text-ink-3">{healthKnown ? 'out of 100' : 'no score yet'}</p>
            </div>
          </div>
          <Stat
            label="Interactions"
            value={interactions.length}
            hint={
              externalTotal === 0 && notConfigured > 0
                ? 'Memory sync not configured'
                : `${synced} synced to memory`
            }
          />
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

      {/* mobile/tablet quick jump bar */}
      <nav
        className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-line bg-surface p-1 xl:hidden"
        aria-label="Deal sections"
      >
        {[
          { id: 'briefing', label: 'Brief', icon: FileText },
          { id: 'timeline', label: 'Timeline', icon: MessageSquare },
          { id: 'ask-panel', label: 'Ask DealMind', icon: MessageSquare },
        ].map(({ id: targetId, label, icon: Icon }) => (
          <button
            key={targetId}
            type="button"
            onClick={() => document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="inline-flex h-9 flex-1 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink"
          >
            <Icon className="size-3.5 text-ink-3" aria-hidden="true" />
            {label}
          </button>
        ))}
      </nav>

      {/* body */}
      <div className="grid gap-4 xl:grid-cols-12">
        <div className="min-w-0 space-y-4 xl:col-span-8">
          <div id="briefing" className="scroll-mt-20">
            <BriefingPanel
              deal={{ ...deal, interactions }}
              interactions={interactions}
              briefing={briefing.data}
              status={briefing.status}
              error={briefing.error}
              onGenerate={generate}
              onAsk={ask}
              onCite={cite}
            />
          </div>

          <div id="timeline" className="scroll-mt-20">
            <Timeline
              dealId={deal.id}
              interactions={interactions}
              highlightId={highlight.id}
              highlightKey={highlight.key}
              onSaved={onSaved}
              onDismissHighlight={() => setHighlight({ id: null, key: 0 })}
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <ConcernsCard concerns={concerns} interactionMap={interactionMap} onCite={cite} />
            <ObjectionsCard objections={objections} interactionMap={interactionMap} onCite={cite} />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[12.5px] text-ink-3">
            <span className="flex items-center gap-1.5">
              <CalendarClock className="size-3.5" />
              Created {formatDate(deal.createdAt)} · {interactions.length} interactions ·{' '}
              {formatCompact(deal.value, deal.currency)} value
            </span>
            <button
              type="button"
              onClick={() => {
                document.getElementById('timeline')?.scrollIntoView({ behavior: 'smooth' })
                setTimeout(() => document.querySelector('#timeline textarea')?.focus(), 400)
              }}
              className="inline-flex items-center gap-1.5 font-medium text-brand-2 hover:underline"
            >
              <MessageSquarePlus className="size-3.5" />
              Log another interaction
            </button>
          </div>
        </div>

        <div className="min-w-0 xl:col-span-4">
          <div id="ask-panel" className="scroll-mt-20">
            <AskPanel
              dealId={deal.id}
              company={deal.company}
              interactions={interactions}
              interactionCount={interactions.length}
              suggestedQuestions={briefing.data?.suggestedQuestions ?? []}
              question={question}
              onQuestionHandled={() => setQuestion(null)}
              onCite={cite}
            />
          </div>
        </div>
      </div>

      <p className="flex items-center gap-2 px-1 text-[12px] text-ink-3">
        <FileText className="size-3.5" aria-hidden="true" />
        Briefs and answers cite recorded Interactions. Confirm with the customer before external use.
      </p>
    </div>
  )
}
