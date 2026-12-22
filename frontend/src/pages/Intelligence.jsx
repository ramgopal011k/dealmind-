import { Link } from 'react-router-dom'
import {
  ArrowUpRight,
  BrainCircuit,
  CircleAlert,
  Database,
  FileText,
  MessageSquare,
  ShieldAlert,
} from 'lucide-react'
import { useAsync } from '../lib/useAsync'
import { useAgentDrawer, useConnection } from '../lib/useConnection'
import { cx, formatCompact, formatDate, formatRelative, stageTone, statusTone } from '../lib/format'
import { Badge, EmptyState, ErrorState, SectionCard, Skeleton } from '../components/primitives'
import { Quote } from '../components/Quote'
import { ConcernsCategoryChart, MemorySyncDonut, RiskExposureChart } from '../components/Charts'

const CATEGORY_LABEL = {
  security: 'Security',
  budget: 'Budget & timing',
  commercial: 'Commercials',
  champion: 'Champion',
  compliance: 'Compliance',
  technical: 'Technical fit',
  general: 'Other',
}

const CATEGORY_FULL = {
  security: 'Security & compliance',
  budget: 'Budget & timing',
  commercial: 'Commercial terms',
  champion: 'Champion & sponsorship',
  compliance: 'Compliance paperwork',
  technical: 'Technical fit',
  general: 'Other concerns',
}

function StatCard({ label, value, hint, tone = 'neutral', icon: Icon, loading }) {
  return (
    <div className="card px-5 py-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-medium text-ink-3">{label}</p>
        <span
          className={cx(
            'flex size-8 items-center justify-center rounded-lg border',
            tone === 'bad'
              ? 'border-bad-border bg-bad-soft text-bad-ink'
              : tone === 'brand'
                ? 'border-brand-border bg-brand-soft text-brand-2'
                : 'border-line bg-raised text-ink-2',
          )}
        >
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>
      {loading ? (
        <Skeleton className="mt-3.5 h-8 w-24" />
      ) : (
        <p
          className={cx(
            'num mt-3 text-[28px] leading-none font-semibold tracking-[-0.035em]',
            tone === 'bad' ? 'text-bad-ink' : 'text-ink',
          )}
        >
          {value}
        </p>
      )}
      <p className="mt-2 text-[12.5px] text-ink-3">{hint}</p>
    </div>
  )
}

export default function Intelligence({ embedded = false } = {}) {
  const { isDemo, mode, path, api: { getIntelligence } } = useConnection()
  const agent = useAgentDrawer()
  const { status, data, error, reload } = useAsync(getIntelligence, [mode])
  const loading = status === 'loading' && !data

  const deals = data?.deals ?? []
  const concerns = data?.concerns ?? []
  const objections = data?.objections ?? []
  const interactions = data?.interactions ?? []
  const interactionMap = new Map(interactions.map((item) => [item.id, item]))

  const openObjections = objections.filter((o) => o.status === 'open')
  const openConcerns = concerns.filter((c) => c.status === 'open')
  const atRisk = deals.filter((d) => d.status === 'At Risk')
  const atRiskValue = atRisk.reduce((sum, d) => sum + d.value, 0)

  const sync = data?.memorySync ?? {
    synced: interactions.filter((i) => i.memoryStatus === 'synced').length,
    pending: interactions.filter((i) => i.memoryStatus === 'pending').length,
    failed: interactions.filter((i) => i.memoryStatus === 'failed').length,
    notConfigured: interactions.filter((i) => i.memoryStatus === 'not_configured').length,
  }
  const externalSyncTotal = sync.synced + sync.pending + sync.failed
  const syncTotal = externalSyncTotal + sync.notConfigured
  const syncRate = externalSyncTotal ? Math.round((sync.synced / externalSyncTotal) * 100) : null

  const attention = [...deals]
    .filter((d) => ['At Risk', 'Stalled'].includes(d.status))
    .sort((a, b) => (b.openObjections ?? 0) - (a.openObjections ?? 0) || b.value - a.value)

  const concernChartData = Object.entries(
    openConcerns.reduce((acc, c) => {
      const key = c.category || 'general'
      acc[key] = acc[key] ?? []
      acc[key].push(c)
      return acc
    }, {}),
  )
    .map(([category, items]) => ({
      category,
      label: CATEGORY_LABEL[category] ?? category,
      fullLabel: CATEGORY_FULL[category] ?? category,
      count: items.length,
      dealsCount: new Set(items.map((c) => c.dealId)).size,
    }))
    .sort((a, b) => b.count - a.count)

  return (
    <div className={embedded ? 'space-y-5' : 'mx-auto max-w-[1440px] space-y-5'}>
      {!embedded ? (
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-[26px] leading-tight font-bold tracking-[-0.03em] text-ink">
                AI Intelligence
              </h1>
              {isDemo && <span className="sample-tag">Sample data</span>}
            </div>
            <p className="mt-1 text-[13.5px] text-ink-3">
              Portfolio-wide Concerns, Objections, risk exposure, and Memory Sync health.
            </p>
          </div>
          <Link to={path('/deals')} className="btn btn-ghost">
            Open pipeline
            <ArrowUpRight className="size-4" />
          </Link>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 border-t border-line pt-5">
          <div>
            <h2 className="font-display text-[19px] font-bold tracking-[-0.02em] text-ink">
              Concerns, Objections &amp; Memory Sync
            </h2>
            <p className="mt-0.5 text-[13px] text-ink-3">
              Risk exposure, recurring themes, and open blockers across your workspace.
            </p>
          </div>
        </div>
      )}

      {status === 'error' ? (
        <div className="card">
          <ErrorState
            title="Could not load intelligence"
            message={error?.message || 'The backend did not return portfolio data.'}
            onRetry={reload}
          />
        </div>
      ) : (
        <>
          <div className={cx('grid grid-cols-1 gap-4', embedded ? 'sm:grid-cols-3' : 'sm:grid-cols-2 xl:grid-cols-4')}>
            {!embedded && (
              <StatCard
                label="Value at risk"
                value={formatCompact(atRiskValue)}
                hint={`${atRisk.length} deal${atRisk.length === 1 ? '' : 's'} marked At Risk`}
                tone="bad"
                icon={CircleAlert}
                loading={loading}
              />
            )}
            <StatCard
              label="Open objections"
              value={openObjections.length}
              hint="unresolved blockers across deals"
              icon={BrainCircuit}
              loading={loading}
            />
            <StatCard
              label="Open concerns"
              value={openConcerns.length}
              hint={`across ${new Set(openConcerns.map((c) => c.dealId)).size} deals`}
              icon={ShieldAlert}
              loading={loading}
            />
            <StatCard
              label="Memory Sync"
              value={syncRate === null ? '—' : `${syncRate}%`}
              hint={
                externalSyncTotal
                  ? `${sync.pending + sync.failed} interaction${sync.pending + sync.failed === 1 ? '' : 's'} need attention`
                  : sync.notConfigured > 0
                    ? `${sync.notConfigured} not configured for external memory`
                    : 'no interactions indexed yet'
              }
              tone="brand"
              icon={Database}
              loading={loading}
            />
          </div>

          {/* visualizations row */}
          <div className="grid gap-4 xl:grid-cols-12">
            <SectionCard
              title="Risk exposure by deal"
              subtitle="Deal value for At Risk and Stalled deals"
              className="xl:col-span-5"
              bodyClassName="p-5"
            >
              {loading ? (
                <Skeleton className="h-[220px] w-full" />
              ) : attention.length === 0 ? (
                <EmptyState
                  icon={CircleAlert}
                  title="No exposed value"
                  description="No deal is currently marked At Risk or Stalled."
                />
              ) : (
                <RiskExposureChart deals={attention} />
              )}
            </SectionCard>

            <SectionCard
              title="Recurring concerns"
              subtitle="Open concerns grouped by theme"
              className="xl:col-span-4"
              bodyClassName="flex flex-col justify-center p-5"
            >
              {loading ? (
                <Skeleton className="h-[220px] w-full" />
              ) : concernChartData.length === 0 ? (
                <EmptyState
                  icon={ShieldAlert}
                  title="No concern clusters"
                  description="Concerns appear once interactions mention risks, compliance, or timing."
                />
              ) : (
                <ConcernsCategoryChart data={concernChartData} />
              )}
            </SectionCard>

            <SectionCard
              title="Memory Sync health"
              subtitle={interactions[0]?.date ? `Last captured ${formatDate(interactions[0].date)}` : 'Indexing status'}
              className="xl:col-span-3"
              bodyClassName="p-5"
              action={<Database className="size-4 text-ink-3" aria-hidden="true" />}
            >
              {loading ? (
                <Skeleton className="h-[220px] w-full" />
              ) : syncTotal === 0 ? (
                <EmptyState
                  icon={Database}
                  title="No sync records"
                  description="Log interactions on a deal to track Memory Sync health."
                />
              ) : (
                <MemorySyncDonut
                  synced={sync.synced}
                  pending={sync.pending}
                  failed={sync.failed}
                  notConfigured={sync.notConfigured}
                />
              )}
            </SectionCard>
          </div>

          {/* deals needing attention */}
          <SectionCard
            title="Deals needing attention"
            subtitle="Sorted by unresolved objections and deal value"
            action={
              <Badge tone={attention.length ? 'bad' : 'good'} dot>
                {attention.length} deal{attention.length === 1 ? '' : 's'}
              </Badge>
            }
          >
            {loading ? (
              <div className="space-y-3 p-5">
                <Skeleton className="h-20" />
                <Skeleton className="h-20" />
                <Skeleton className="h-20" />
              </div>
            ) : attention.length === 0 ? (
              <EmptyState
                icon={CircleAlert}
                title="Nothing needs attention"
                description="No deal is currently marked At Risk or Stalled."
              />
            ) : (
              <ul className="divide-y divide-line/75">
                {attention.map((deal) => {
                  const dealObjections = openObjections.filter((o) => o.dealId === deal.id)
                  const dealConcerns = openConcerns.filter((c) => c.dealId === deal.id)
                  return (
                    <li key={deal.id} className="row-hover">
                      <Link to={path(`/deals/${deal.id}`)} className="block px-5 py-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-raised text-[11.5px] font-semibold text-ink-2">
                              {deal.company.slice(0, 2).toUpperCase()}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-[14.5px] font-semibold text-ink">{deal.company}</p>
                              <p className="text-[12.5px] text-ink-3">
                                {deal.owner} · last interaction {formatRelative(deal.lastInteractionAt)}
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="num text-[14px] font-semibold text-ink">{formatCompact(deal.value)}</span>
                            <Badge tone={stageTone(deal.stage)}>{deal.stage}</Badge>
                            <Badge tone={statusTone(deal.status)} dot>
                              {deal.status}
                            </Badge>
                          </div>
                        </div>

                        {deal.summary && (
                          <p className="mt-2 line-clamp-2 text-[13.5px] leading-relaxed text-ink-2">
                            {deal.summary}
                          </p>
                        )}

                        {dealObjections[0]?.quote && (
                          <div className="mt-2.5">
                            <Quote
                              quote={dealObjections[0].quote}
                              interactionId={dealObjections[0].sourceInteractionIds?.[0]}
                              interaction={interactionMap.get(dealObjections[0].sourceInteractionIds?.[0])}
                            />
                          </div>
                        )}

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            {dealObjections.slice(0, 2).map((o) => (
                              <span
                                key={o.id}
                                className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-bad-border bg-bad-soft px-2 py-0.5 text-[12px] font-medium text-bad-ink"
                              >
                                <CircleAlert className="size-3.5 shrink-0" />
                                <span className="truncate">{o.label}</span>
                              </span>
                            ))}
                            {dealObjections.length > 2 && (
                              <span className="text-[12px] text-ink-3">+{dealObjections.length - 2} more</span>
                            )}
                            {dealObjections.length === 0 &&
                              dealConcerns.slice(0, 2).map((c) => (
                                <span key={c.id} className="chip">
                                  {c.label}
                                </span>
                              ))}
                          </div>
                          <div className="ml-auto flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault()
                                e.stopPropagation()
                                agent?.openAgent({ dealId: deal.id, tab: 'briefing' })
                              }}
                              className="btn btn-ghost h-8 px-2.5 text-[12.5px]"
                            >
                              <FileText className="size-3.5" aria-hidden="true" />
                              Brief
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault()
                                e.stopPropagation()
                                agent?.openAgent({ dealId: deal.id, tab: 'ask' })
                              }}
                              className="btn btn-accent h-8 px-2.5 text-[12.5px]"
                            >
                              <MessageSquare className="size-3.5" aria-hidden="true" />
                              Ask
                            </button>
                          </div>
                        </div>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </SectionCard>
        </>
      )}
    </div>
  )
}
