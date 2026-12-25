import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowUpRight, ChevronRight, FileText, Plus } from 'lucide-react'
import { useAsync } from '../lib/useAsync'
import { useConnection } from '../lib/useConnection'
import { SAMPLE_ONBOARDING_NOTE } from '../services/demo'
import { cx, formatCompact, stageTone, statusTone } from '../lib/format'
import { Badge, ErrorState, Field, SkeletonRows, Spinner, useToast } from '../components/primitives'

const CLOSED_STAGES = new Set(['Closed Won', 'Closed Lost'])
const CLOSED_STATUSES = new Set(['Won', 'Lost'])
const STALE_DAYS = 14
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function daysSince(iso) {
  if (!iso) return null
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return null
  return Math.max(0, Math.floor((Date.now() - then) / 86400000))
}

function cleanReason(raw) {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (!trimmed || UUID_PATTERN.test(trimmed)) return ''
  return trimmed
}

function isOpenDeal(deal) {
  if (CLOSED_STAGES.has(deal.stage)) return false
  if (CLOSED_STATUSES.has(deal.status)) return false
  return true
}

function detectBrowserTimezone() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    return typeof tz === 'string' && tz.trim() ? tz.trim() : 'UTC'
  } catch {
    return 'UTC'
  }
}

function classifyDeal(deal, reasonsByDealId) {
  const openObjections = Number(deal.openObjections) || 0
  const overdueOurs = Number(deal.overdueOursCommitments) || 0
  const overdueTheirs = Number(deal.overdueTheirsCommitments) || 0
  const riskLevel = String(deal.riskLevel ?? '').toLowerCase()
  const isHighRisk = deal.status === 'At Risk' || riskLevel === 'high' || riskLevel === 'critical'
  const isMediumRisk = !isHighRisk && (deal.status === 'Stalled' || riskLevel === 'medium')
  const silentDays = daysSince(deal.lastInteractionAt)
  const isStale = silentDays !== null && silentDays >= STALE_DAYS

  const rawReasons = reasonsByDealId.get(deal.id) ?? []
  const cleanedReasons = rawReasons.map(cleanReason).filter(Boolean)
  const silentPart = silentDays !== null && silentDays > 0 ? ` · ${silentDays}d silent` : ''

  let tier = 5
  let reason = ''
  let tone = 'neutral'

  if (openObjections > 0 || overdueOurs > 0) {
    tier = 1
    tone = 'bad'
    if (overdueOurs > 0 && openObjections === 0) {
      const label = deal.nextOverdueOursLabel || `${overdueOurs} overdue commitment${overdueOurs === 1 ? '' : 's'}`
      reason = `Overdue (ours): ${label}${silentPart}`
    } else if (cleanedReasons.length > 0) {
      const extraCount = openObjections > 1 ? openObjections - 1 : 0
      const extraParts = []
      if (extraCount > 0) extraParts.push(`+${extraCount} more`)
      if (overdueOurs > 0) extraParts.push(`${overdueOurs} overdue ours`)
      const extra = extraParts.length ? ` (${extraParts.join(', ')})` : ''
      reason = `${cleanedReasons[0]}${extra}${silentPart}`
    } else {
      const parts = [`${openObjections} open objection${openObjections === 1 ? '' : 's'}`]
      if (overdueOurs > 0) parts.push(`${overdueOurs} overdue (ours)`)
      reason = `${parts.join(' · ')}${silentPart}`
    }
  } else if (overdueTheirs > 0) {
    tier = 2
    tone = 'warn'
    const label = deal.nextOverdueTheirsLabel || `${overdueTheirs} overdue commitment${overdueTheirs === 1 ? '' : 's'}`
    reason = `Waiting (theirs): ${label}${silentPart}`
  } else if (isHighRisk) {
    tier = 3
    tone = 'bad'
    reason = `${deal.status === 'At Risk' ? 'Marked At Risk' : 'High risk'}${silentPart}`
  } else if (isMediumRisk) {
    tier = 4
    tone = 'warn'
    reason = `${deal.status === 'Stalled' ? 'Stalled' : 'Medium risk'}${silentPart}`
  } else if (isStale) {
    tier = 5
    tone = 'warn'
    reason = `${silentDays}d since last interaction`
  } else {
    tier = 6
    tone = 'good'
    if (deal.status === 'New') {
      reason = silentDays !== null && silentDays > 0 ? `New · ${silentDays}d since last interaction` : 'New opportunity'
    } else {
      reason = silentDays !== null && silentDays > 0 ? `On track · ${silentDays}d since last interaction` : 'On track'
    }
  }

  return {
    deal,
    tier,
    openObjections,
    overdueOurs,
    overdueTheirs,
    isHighRisk,
    silentDays: silentDays ?? -1,
    reason,
    tone,
  }
}

export function rankOpenDeals(deals = [], priorityDeals = []) {
  const reasonsByDealId = new Map()
  if (Array.isArray(priorityDeals)) {
    for (const entry of priorityDeals) {
      const id = entry?.id ?? entry?.deal?.id
      if (!id) continue
      const list = Array.isArray(entry?.reasons)
        ? entry.reasons.map((r) => (typeof r === 'string' ? r : r?.label ?? '')).filter(Boolean)
        : []
      if (list.length > 0) reasonsByDealId.set(String(id), list)
    }
  }

  return deals
    .filter(isOpenDeal)
    .map((deal) => classifyDeal(deal, reasonsByDealId))
    .sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier
      const valueDiff = (Number(b.deal.value) || 0) - (Number(a.deal.value) || 0)
      if (valueDiff !== 0) return valueDiff
      if (a.tier === 1 && a.openObjections !== b.openObjections) {
        return b.openObjections - a.openObjections
      }
      if ((a.tier === 3 || a.tier === 4) && a.silentDays !== b.silentDays) {
        return b.silentDays - a.silentDays
      }
      return String(a.deal.company || '').localeCompare(String(b.deal.company || ''))
    })
}

function OnboardingView() {
  const navigate = useNavigate()
  const { account, path, api: { createDeal, addInteraction, updateWorkspaceTimezone } } = useConnection()
  const { push } = useToast()

  const detectedTz = useMemo(() => detectBrowserTimezone(), [])
  const [company, setCompany] = useState('')
  const [note, setNote] = useState('')
  const [title, setTitle] = useState('')
  const [timezone, setTimezone] = useState(account?.workspace_timezone && account.workspace_timezone !== 'UTC' ? account.workspace_timezone : detectedTz)
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')

  const fillSample = () => {
    setCompany(SAMPLE_ONBOARDING_NOTE.company)
    setTitle(SAMPLE_ONBOARDING_NOTE.title)
    setNote(SAMPLE_ONBOARDING_NOTE.content)
    setErrors({})
    setSubmitError('')
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const nextErrors = {}
    if (!company.trim()) nextErrors.company = 'Enter a customer company name.'
    if (!note.trim()) nextErrors.note = 'Paste a meeting note to generate your brief.'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setSubmitting(true)
    setSubmitError('')
    try {
      if (timezone && updateWorkspaceTimezone && (account?.role === 'owner' || account?.role === 'manager')) {
        try {
          await updateWorkspaceTimezone(timezone)
        } catch {
          // Non-fatal: still create the deal and note.
        }
      }
      const created = await createDeal({
        company: company.trim(),
        value: 0,
        stage: 'Discovery',
        status: 'New',
      })
      await addInteraction(created.id, {
        type: 'meeting',
        title: title.trim() || 'Discovery meeting',
        content: note.trim(),
      })
      push({
        title: 'Deal created',
        description: `${created.company} is ready with your first Brief.`,
        tone: 'success',
      })
      navigate(path(`/deals/${created.id}`))
    } catch (err) {
      setSubmitError(err?.message || 'Could not create the deal and save the note.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl py-8 sm:py-12">
      <div className="card p-6 sm:p-8">
        <p className="eyebrow">First brief</p>
        <h1 className="mt-2 font-display text-[28px] leading-tight font-bold tracking-[-0.03em] text-ink">
          Paste a meeting note and see your brief.
        </h1>
        <p className="mt-2.5 text-[14.5px] leading-relaxed text-ink-2">
          DealMind turns a customer conversation into a one-minute Brief with tracked Concerns, open Objections, and
          clickable Customer Quotes linked straight back to the source note.
        </p>

        <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
          <Field label="Company name" htmlFor="onboarding-company">
            <input
              id="onboarding-company"
              className="field"
              placeholder="e.g. Acme Technologies"
              value={company}
              onChange={(e) => {
                setCompany(e.target.value)
                setErrors((prev) => ({ ...prev, company: undefined }))
              }}
              aria-invalid={Boolean(errors.company)}
              autoComplete="off"
            />
            {errors.company && <p className="text-[12.5px] text-bad-ink">{errors.company}</p>}
          </Field>

          <Field
            label="Meeting note"
            htmlFor="onboarding-note"
            hint="Paste notes from a discovery call, meeting, or email."
          >
            <textarea
              id="onboarding-note"
              rows={7}
              className="field resize-y font-sans leading-relaxed"
              placeholder="Paste your meeting note here…"
              value={note}
              onChange={(e) => {
                setNote(e.target.value)
                setErrors((prev) => ({ ...prev, note: undefined }))
              }}
              aria-invalid={Boolean(errors.note)}
            />
            {errors.note && <p className="text-[12.5px] text-bad-ink">{errors.note}</p>}
          </Field>

          <Field
            label="Workspace timezone"
            htmlFor="onboarding-timezone"
            hint="Used to evaluate overdue Commitments on the right calendar day."
          >
            <select
              id="onboarding-timezone"
              className="field"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            >
              {[...new Set([
                timezone,
                detectedTz,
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
          </Field>

          {submitError && (
            <div
              role="alert"
              className="rounded-lg border border-bad-border bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad-ink"
            >
              {submitError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button type="submit" disabled={submitting} className="btn btn-primary">
              {submitting ? <Spinner className="size-4" /> : <FileText className="size-4" aria-hidden="true" />}
              {submitting ? 'Creating brief…' : 'Create deal & see brief'}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={fillSample}
              className="btn btn-soft"
            >
              Try a sample note
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default function Today() {
  const navigate = useNavigate()
  const { isDemo, mode, path, api: { getDashboard } } = useConnection()
  const { status, data, error, reload } = useAsync(getDashboard, [mode])

  const loading = status === 'loading' && !data
  const failed = status === 'error'
  const deals = useMemo(() => data?.deals ?? [], [data?.deals])
  const priorityDeals = useMemo(() => data?.priorityDeals ?? [], [data?.priorityDeals])

  const ranked = useMemo(() => rankOpenDeals(deals, priorityDeals), [deals, priorityDeals])
  const activePipeline = useMemo(
    () => ranked.reduce((sum, item) => sum + (Number(item.deal.value) || 0), 0),
    [ranked],
  )
  const blockerCount = useMemo(() => ranked.filter((item) => item.tier === 1).length, [ranked])

  const todayLabel = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

  if (!loading && !failed && deals.length === 0) {
    return <OnboardingView />
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-[26px] leading-tight font-bold tracking-[-0.03em] text-ink">
              Today
            </h1>
            {isDemo && <span className="sample-tag">Sample data</span>}
          </div>
          <p className="mt-1 text-[13.5px] text-ink-3">
            {todayLabel}
            {!loading && !failed && (
              <>
                {' · '}
                {ranked.length} open deal{ranked.length === 1 ? '' : 's'}
                {' · '}
                {formatCompact(activePipeline)} active pipeline
                {blockerCount > 0 ? ` · ${blockerCount} with open objections` : ''}
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link to={path('/portfolio')} className="btn btn-ghost">
            Portfolio
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </Link>
          <button type="button" onClick={() => navigate(path('/deals?new=1'))} className="btn btn-primary">
            <Plus className="size-4" aria-hidden="true" />
            New deal
          </button>
        </div>
      </div>

      {failed ? (
        <div className="card">
          <ErrorState
            title="Could not load Today"
            message={error?.message || 'The backend did not return your deals.'}
            onRetry={reload}
          />
        </div>
      ) : loading ? (
        <div className="card p-5">
          <SkeletonRows rows={5} />
        </div>
      ) : ranked.length === 0 ? (
        <div className="card px-6 py-10 text-center">
          <p className="font-display text-[17px] font-semibold text-ink">All deals are closed</p>
          <p className="mt-1.5 text-[13.5px] text-ink-3">
            Create a new deal to track upcoming conversations and prepare your Brief.
          </p>
          <div className="mt-5 flex justify-center gap-2.5">
            <Link to={path('/portfolio')} className="btn btn-ghost">
              Open Portfolio
            </Link>
            <button type="button" onClick={() => navigate(path('/deals?new=1'))} className="btn btn-primary">
              <Plus className="size-4" aria-hidden="true" />
              New deal
            </button>
          </div>
        </div>
      ) : (
        <section className="card overflow-hidden" aria-label="Open deals ranked by priority">
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <p className="eyebrow">Focus order</p>
            <p className="text-[12px] text-ink-3">Blockers · Waiting on customer · Risk · 14+ days silent</p>
          </div>
          <ul aria-label="Deals needing focus" className="divide-y divide-line/80">
            {ranked.map(({ deal, reason, tone }) => (
              <li key={deal.id} data-company={deal.company}>
                <Link
                  to={path(`/deals/${deal.id}`)}
                  className="row-hover group flex items-center gap-4 px-5 py-4"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-raised text-[11.5px] font-semibold text-ink-2">
                    {deal.company.slice(0, 2).toUpperCase()}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-[14.5px] font-semibold text-ink">{deal.company}</p>
                      <Badge tone={stageTone(deal.stage)}>{deal.stage}</Badge>
                    </div>
                    <p
                      className={cx(
                        'mt-1 truncate text-[13px]',
                        tone === 'bad'
                          ? 'font-medium text-bad-ink'
                          : tone === 'warn'
                            ? 'font-medium text-warn-ink'
                            : 'text-ink-3',
                      )}
                    >
                      {reason}
                    </p>
                  </div>

                  <div className="hidden shrink-0 items-center gap-3 sm:flex">
                    <span className="num text-[13.5px] font-medium text-ink-2">{formatCompact(deal.value)}</span>
                    <Badge tone={statusTone(deal.status)} dot>
                      {deal.status}
                    </Badge>
                  </div>
                  <ChevronRight
                    className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!loading && !failed && ranked.length > 0 && (
        <p className="px-1 text-[12.5px] text-ink-3">
          Select any deal to open its auto-saved Brief. View charts, risk exposure, and Memory Sync health in{' '}
          <Link to={path('/portfolio')} className="font-medium text-brand-2 hover:underline">
            Portfolio
          </Link>
          .
        </p>
      )}
    </div>
  )
}
