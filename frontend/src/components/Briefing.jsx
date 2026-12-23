import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CircleDot,
  FileText,
  RefreshCw,
  Share2,
  Target,
} from 'lucide-react'
import { cx, formatDate, formatTime } from '../lib/format'
import { Badge, ErrorState, Skeleton } from './primitives'
import { CiteChip } from './Cite'
import { Quote } from './Quote'
import ExportBriefModal from './ExportBriefModal'

const RISK = {
  high: { tone: 'bad', label: 'High risk' },
  medium: { tone: 'warn', label: 'Medium risk' },
  low: { tone: 'good', label: 'Low risk' },
}

const SEV_DOT = {
  critical: 'bg-bad',
  high: 'bg-bad',
  medium: 'bg-warn',
  low: 'bg-ink-3',
}

const STEPS = [
  'Reading recorded interactions…',
  'Linking concerns and objections…',
  'Checking what changed recently…',
  'Drafting recommendations with citations…',
]

function Generating({ count }) {
  const [step, setStep] = useState(0)

  useEffect(() => {
    const id = setInterval(() => setStep((s) => (s + 1) % STEPS.length), 1100)
    return () => clearInterval(id)
  }, [])

  return (
    <div className="px-5 py-6">
      <div className="flex items-center gap-2.5 text-[13.5px] text-brand-2">
        <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
        <span className="font-semibold">{STEPS[step]}</span>
      </div>
      <p className="mt-1 text-[12.5px] text-ink-3">
        Grounding on {count} recorded interaction{count === 1 ? '' : 's'}
      </p>
      <div className="mt-5 space-y-2.5">
        <Skeleton className="h-3.5 w-[88%]" />
        <Skeleton className="h-3.5 w-[72%]" />
        <Skeleton className="h-3.5 w-[80%]" />
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-11" />
          <Skeleton className="h-11" />
        </div>
        <div className="space-y-2">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-11" />
          <Skeleton className="h-11" />
        </div>
      </div>
    </div>
  )
}

function SectionLabel({ icon: Icon, children, count }) {
  return (
    <div className="mb-2.5 flex items-center gap-2">
      {Icon && <Icon className="size-3.5 text-ink-3" />}
      <h3 className="eyebrow">{children}</h3>
      {typeof count === 'number' && (
        <span className="num rounded border border-line bg-raised px-1.5 py-0.5 text-[11.5px] text-ink-3">
          {count}
        </span>
      )}
    </div>
  )
}

function WhatChangedSection({ diff }) {
  const [open, setOpen] = useState(true)
  if (!diff) return null
  const total =
    (diff.new_interactions?.length ?? 0) +
    (diff.opened_concerns?.length ?? 0) +
    (diff.resolved_concerns?.length ?? 0) +
    (diff.opened_objections?.length ?? 0) +
    (diff.resolved_objections?.length ?? 0) +
    (diff.opened_commitments?.length ?? 0) +
    (diff.completed_commitments?.length ?? 0) +
    (diff.deal_changes?.length ?? 0)

  return (
    <div className="border-b border-line bg-inset/60 px-5 py-3">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 text-left"
      >
        <span className="flex items-center gap-2">
          <span className="eyebrow">What changed</span>
          {diff.has_baseline && (
            <Badge tone={total > 0 ? 'brand' : 'neutral'}>{total}</Badge>
          )}
        </span>
        <span className="text-[12px] text-ink-3">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <div className="mt-2.5 space-y-2 text-[13px] text-ink-2">
          <p className="text-ink-3">{diff.message}</p>
          {diff.has_baseline && total > 0 && (
            <ul className="space-y-1.5">
              {(diff.deal_changes ?? []).map((ev) => (
                <li key={ev.id}>
                  <span className="font-medium text-ink">{ev.field}</span>: {ev.old_value ?? '—'} → {ev.new_value ?? '—'}
                </li>
              ))}
              {(diff.new_interactions ?? []).map((i) => (
                <li key={i.id}>
                  New {i.interaction_type}: <span className="font-medium text-ink">{i.title || i.interaction_type}</span>
                </li>
              ))}
              {(diff.opened_objections ?? []).map((o) => (
                <li key={`oo-${o.id}`} className="text-bad-ink">Opened objection: {o.label}</li>
              ))}
              {(diff.resolved_objections ?? []).map((o) => (
                <li key={`ro-${o.id}`} className="text-good-ink">Resolved objection: {o.label}</li>
              ))}
              {(diff.opened_concerns ?? []).map((c) => (
                <li key={`oc-${c.id}`}>Opened concern: {c.label}</li>
              ))}
              {(diff.resolved_concerns ?? []).map((c) => (
                <li key={`rc-${c.id}`} className="text-good-ink">Resolved concern: {c.label}</li>
              ))}
              {(diff.opened_commitments ?? []).map((c) => (
                <li key={`om-${c.id}`}>New commitment ({c.direction}): {c.label}</li>
              ))}
              {(diff.completed_commitments ?? []).map((c) => (
                <li key={`cm-${c.id}`} className="text-good-ink">Commitment {c.status}: {c.label}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

export default function BriefingPanel({
  deal,
  interactions,
  briefing,
  diff = null,
  status,
  error,
  onGenerate,
  onAsk,
  onCite,
  embedded = false,
}) {
  const [exportOpen, setExportOpen] = useState(false)
  const loading = status === 'loading'
  const risk = RISK[(briefing?.riskLevel || '').toLowerCase()]
  const hasBriefing = Boolean(briefing)
  const interactionList = interactions ?? deal?.interactions ?? []
  const interactionMap = new Map(interactionList.map((item) => [item.id, item]))
  const briefStatus = briefing?.status ?? 'ready'
  const isUpdating = loading || briefStatus === 'updating'
  const isStale = Boolean(briefing?.isStale || briefStatus === 'stale')
  const isDeterministic = briefing?.generationMode === 'deterministic'

  return (
    <section className={cx('relative overflow-hidden', embedded ? 'bg-panel' : 'card')} aria-label="Brief">
      <header className="relative flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <div className="flex items-center gap-3">
          <span className="flex size-8 items-center justify-center rounded-lg border border-brand-border bg-brand-soft">
            <FileText className="size-4 text-brand-2" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-display text-[15px] font-semibold text-ink">Brief</h2>
            <p className="text-[12.5px] text-ink-3">
              {hasBriefing
                ? `Generated ${formatDate(briefing.generatedAt)}, ${formatTime(briefing.generatedAt)} · ${interactionList.length} interactions`
                : 'Grounded in this deal’s recorded interactions'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasBriefing && isUpdating && (
            <Badge tone="brand" dot>
              Updating…
            </Badge>
          )}
          {hasBriefing && !isUpdating && isStale && (
            <Badge tone="warn" dot>
              Stale
            </Badge>
          )}
          {hasBriefing && isDeterministic && (
            <Badge tone="neutral">Deterministic fallback</Badge>
          )}
          {hasBriefing && risk && (
            <Badge tone={risk.tone} dot>
              {risk.label}
            </Badge>
          )}
          {hasBriefing && (
            <>
              <button
                type="button"
                onClick={() => setExportOpen(true)}
                className="btn btn-ghost h-8 px-2.5 text-[12.5px]"
              >
                <Share2 className="size-3.5" aria-hidden="true" />
                Share / Export
              </button>
              <button type="button" onClick={onGenerate} disabled={loading} className="btn btn-ghost h-8 px-2.5 text-[12.5px]">
                <RefreshCw className={cx('size-3.5', loading && 'animate-spin')} />
                Refresh
              </button>
            </>
          )}
        </div>
      </header>

      <WhatChangedSection diff={diff} />

      {status === 'error' && !hasBriefing ? (
        <ErrorState
          title="Brief could not be generated"
          message={error?.message || 'The AI service did not respond.'}
          onRetry={onGenerate}
        />
      ) : loading && !hasBriefing ? (
        <Generating count={deal.interactions?.length ?? 0} />
      ) : !hasBriefing ? (
        <div className="relative px-6 py-10 text-center">
          <span className="mx-auto flex size-12 items-center justify-center rounded-xl border border-brand-border bg-brand-soft">
            <FileText className="size-5 text-brand-2" aria-hidden="true" />
          </span>
          <h3 className="mt-4 font-display text-[18px] font-semibold tracking-[-0.02em] text-ink">
            Prepare for your next meeting
          </h3>
          <p className="mx-auto mt-2 max-w-md text-[13.5px] leading-relaxed text-ink-2">
            DealMind reads every recorded interaction on {deal.company} — concerns, postponements, and open
            objections — and builds a Brief backed by clickable Customer Quotes.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button type="button" onClick={onGenerate} className="btn btn-primary">
              <FileText className="size-4" aria-hidden="true" />
              Generate Brief
            </button>
            <button type="button" onClick={() => onAsk?.('What should I discuss in the next meeting?')} className="btn btn-ghost">
              Ask instead
              <ArrowRight className="size-4" />
            </button>
          </div>
          <p className="mt-4 text-[12.5px] text-ink-3">
            {deal.interactions?.length ?? 0} interactions · {deal.concerns?.length ?? 0} concerns ·{' '}
            {deal.objections?.filter((o) => o.status === 'open').length ?? 0} open objections
          </p>
        </div>
      ) : (
        <div className="relative space-y-5 px-5 py-5">
          {briefing.headline && (
            <p className="rounded-xl border border-brand-border bg-brand-soft px-4 py-3 text-[14px] leading-relaxed font-medium text-ink">
              {briefing.headline}
            </p>
          )}

          {briefing.customerOverview && (
            <div>
              <SectionLabel icon={FileText}>Customer overview</SectionLabel>
              <p className="text-[13.5px] leading-[1.7] text-ink-2">{briefing.customerOverview}</p>
            </div>
          )}

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <SectionLabel icon={AlertTriangle} count={briefing.previousConcerns?.length}>
                Previous concerns
              </SectionLabel>
              {briefing.previousConcerns?.length ? (
                <ul className="space-y-2.5">
                  {briefing.previousConcerns.map((c, i) => (
                    <li key={`${c.label}-${i}`} className="rounded-lg border border-line bg-inset px-3.5 py-2.5">
                      <div className="flex items-start gap-2">
                        <span
                          className={cx('mt-2 size-1.5 shrink-0 rounded-full', SEV_DOT[(c.severity || '').toLowerCase()] ?? 'bg-ink-3')}
                        />
                        <div className="min-w-0">
                          <p className="text-[13.5px] font-semibold text-ink">{c.label}</p>
                          {c.detail && <p className="mt-0.5 text-[13px] leading-relaxed text-ink-2">{c.detail}</p>}
                          {c.quote && (
                            <Quote
                              className="mt-1.5"
                              quote={c.quote}
                              interactionId={c.sourceInteractionIds?.[0]}
                              interaction={interactionMap.get(c.sourceInteractionIds?.[0])}
                              onClick={onCite}
                            />
                          )}
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {(c.sourceInteractionIds ?? []).map((id) => (
                              <CiteChip key={id} id={id} onClick={onCite} />
                            ))}
                            {c.status && c.status !== 'open' && <Badge tone="good">resolved</Badge>}
                          </div>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-ink-3">No concerns have been extracted yet.</p>
              )}
            </div>

            <div>
              <SectionLabel icon={CircleDot} count={briefing.recentDevelopments?.length}>
                Recent developments
              </SectionLabel>
              {briefing.recentDevelopments?.length ? (
                <ul className="space-y-2.5">
                  {briefing.recentDevelopments.map((d, i) => (
                    <li key={i} className="flex gap-2.5 text-[13.5px] leading-relaxed text-ink-2">
                      <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand" />
                      <span>{d}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-ink-3">No recent interactions to summarize.</p>
              )}
            </div>
          </div>

          {briefing.commitments?.length > 0 && (
            <div>
              <SectionLabel icon={Target} count={briefing.commitments.length}>
                Open commitments
              </SectionLabel>
              <ul className="space-y-2">
                {briefing.commitments.map((c) => (
                  <li key={c.id} className="rounded-lg border border-line bg-inset px-3.5 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={c.direction === 'ours' ? 'brand' : 'warn'}>
                        {c.direction === 'ours' ? 'Ours' : 'Theirs'}
                      </Badge>
                      {c.dueDate && (
                        <span className="num text-[12px] text-ink-3">Due {formatDate(c.dueDate)}</span>
                      )}
                      {c.status !== 'open' && <Badge tone="good">{c.status}</Badge>}
                    </div>
                    <p className="mt-1.5 text-[13.5px] font-medium text-ink">{c.label}</p>
                    {c.quote && (
                      <Quote
                        className="mt-1.5"
                        quote={c.quote}
                        interactionId={c.sourceInteractionId}
                        interaction={interactionMap.get(c.sourceInteractionId)}
                        onClick={onCite}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <SectionLabel icon={AlertTriangle} count={briefing.unresolvedObjections?.length}>
                Unresolved objections
              </SectionLabel>
              {briefing.unresolvedObjections?.length ? (
                <ul className="space-y-2">
                  {briefing.unresolvedObjections.map((o, i) => (
                    <li
                      key={`${o.label}-${i}`}
                      className="rounded-lg border border-bad-border bg-bad-soft px-3.5 py-2.5"
                    >
                      <div className="flex items-start gap-2">
                        <CircleDot className="mt-0.5 size-3.5 shrink-0 text-bad-ink" />
                        <div className="min-w-0">
                          <p className="text-[13.5px] leading-snug text-ink">{o.label}</p>
                          {o.quote && (
                            <Quote
                              className="mt-1.5"
                              quote={o.quote}
                              interactionId={o.sourceInteractionIds?.[0]}
                              interaction={interactionMap.get(o.sourceInteractionIds?.[0])}
                              onClick={onCite}
                            />
                          )}
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {(o.sourceInteractionIds ?? []).map((id) => (
                              <CiteChip key={id} id={id} onClick={onCite} />
                            ))}
                          </div>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="flex items-center gap-1.5 text-[13px] text-good-ink">
                  <Check className="size-4" /> No open objections on record.
                </p>
              )}
            </div>

            <div>
              <SectionLabel icon={Target} count={briefing.recommendations?.length}>
                Recommendations
              </SectionLabel>
              {briefing.recommendations?.length ? (
                <ol className="space-y-2.5">
                  {briefing.recommendations.map((r, i) => (
                    <li key={i} className="flex gap-2.5">
                      <span className="num mt-0.5 flex size-5.5 shrink-0 items-center justify-center rounded-md border border-brand-border bg-brand-soft text-[11.5px] font-semibold text-brand-2">
                        {i + 1}
                      </span>
                      <p className="text-[13.5px] leading-relaxed text-ink-2">{r}</p>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-[13px] text-ink-3">No recommendations available.</p>
              )}
            </div>
          </div>

          {briefing.suggestedQuestions?.length > 0 && (
            <div>
              <SectionLabel>Suggested questions</SectionLabel>
              <div className="flex flex-wrap gap-2">
                {briefing.suggestedQuestions.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => onAsk?.(q)}
                    className="group inline-flex items-center gap-1.5 rounded-full border border-line-2 bg-inset px-3 py-1.5 text-[12.5px] text-ink-2 transition-colors hover:border-brand-border hover:bg-brand-soft hover:text-brand-2"
                  >
                    {q}
                    <ArrowRight className="size-3 opacity-0 transition-opacity group-hover:opacity-100" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {briefing.references?.length > 0 && (
            <div className="border-t border-line pt-4">
              <SectionLabel icon={FileText}>Supporting customer quotes</SectionLabel>
              <ul className="space-y-3">
                {briefing.references.map((ref, i) => {
                  const source = interactionMap.get(ref.interactionId)
                  if (ref.quote) {
                    return (
                      <li key={`${ref.interactionId}-${i}`}>
                        <Quote
                          quote={ref.quote}
                          interactionId={ref.interactionId}
                          interaction={source}
                          contactName={ref.contactName}
                          type={ref.type}
                          date={ref.date}
                          onClick={onCite}
                        />
                      </li>
                    )
                  }
                  return (
                    <li key={`${ref.interactionId}-${i}`} className="flex items-start gap-2.5">
                      <CiteChip id={ref.interactionId} onClick={onCite} />
                      {ref.date && (
                        <p className="text-[12px] text-ink-3">{formatDate(ref.date)}</p>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </div>
      )}
      {hasBriefing && (
        <ExportBriefModal
          open={exportOpen}
          deal={deal}
          brief={briefing}
          onClose={() => setExportOpen(false)}
        />
      )}
    </section>
  )
}
