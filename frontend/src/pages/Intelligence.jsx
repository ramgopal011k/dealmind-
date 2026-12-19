import { Link } from 'react-router-dom'
import {
  ArrowUpRight,
  BrainCircuit,
  CircleAlert,
  Database,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  Users,
} from 'lucide-react'
import { useAsync } from '../lib/useAsync'
import { useConnection } from '../lib/useConnection'
import { cx, formatCompact, formatDate, formatRelative, stageTone, statusTone } from '../lib/format'
import { Badge, EmptyState, ErrorState, SectionCard, Skeleton } from '../components/primitives'

const CATEGORY_LABEL = {
  security: 'Security & compliance',
  budget: 'Budget & timing',
  commercial: 'Commercial terms',
  champion: 'Champion & sponsorship',
  compliance: 'Compliance paperwork',
  technical: 'Technical fit',
  general: 'Other signals',
}

const CATEGORY_ICON = {
  security: ShieldAlert,
  budget: TrendingDown,
  commercial: Users,
  champion: Users,
  compliance: ShieldAlert,
}

function StatCard({ label, value, hint, tone = 'neutral', icon: Icon, loading }) {
  return (
    <div className="card px-4 py-3.5">
      <div className="flex items-center justify-between">
        <p className="text-[11.5px] font-medium text-ink-3">{label}</p>
        <Icon
          className={cx(
            'size-3.5',
            tone === 'bad' ? 'text-[#fb9aa6]' : tone === 'brand' ? 'text-brand-2' : 'text-ink-3',
          )}
        />
      </div>
      {loading ? (
        <Skeleton className="mt-3 h-7 w-20" />
      ) : (
        <p
          className={cx(
            'num mt-2.5 text-[24px] leading-none font-semibold tracking-[-0.04em]',
            tone === 'bad' ? 'text-[#fb9aa6]' : 'text-ink',
          )}
        >
          {value}
        </p>
      )}
      <p className="mt-2 text-[11px] text-ink-3">{hint}</p>
    </div>
  )
}

export default function Intelligence() {
  const { isDemo, mode, path, api: { getIntelligence } } = useConnection()
  const { status, data, error, reload } = useAsync(getIntelligence, [mode])
  const loading = status === 'loading' && !data

  const deals = data?.deals ?? []
  const concerns = data?.concerns ?? []
  const objections = data?.objections ?? []
  const interactions = data?.interactions ?? []

  const openObjections = objections.filter((o) => o.status === 'open')
  const openConcerns = concerns.filter((c) => c.status === 'open')
  const atRisk = deals.filter((d) => d.status === 'At Risk')
  const atRiskValue = atRisk.reduce((sum, d) => sum + d.value, 0)
  const synced = interactions.filter((i) => i.memoryStatus === 'synced').length
  const pending = interactions.filter((i) => i.memoryStatus === 'pending').length
  const failed = interactions.filter((i) => i.memoryStatus === 'failed').length
  const syncRate = interactions.length ? Math.round((synced / interactions.length) * 100) : null

  const attention = [...deals]
    .filter((d) => ['At Risk', 'Stalled'].includes(d.status))
    .sort((a, b) => (b.openObjections ?? 0) - (a.openObjections ?? 0) || b.value - a.value)

  const byCategory = Object.entries(
    openConcerns.reduce((acc, c) => {
      const key = c.category || 'general'
      acc[key] = acc[key] ?? []
      acc[key].push(c)
      return acc
    }, {}),
  ).sort((a, b) => b[1].length - a[1].length)

  return (
    <div className="mx-auto max-w-[1440px] space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[20px] font-semibold tracking-[-0.025em] text-ink">AI Intelligence</h1>
            {isDemo && (
              <span className="rounded border border-[#4a3a17] bg-[#1c1709] px-1.5 py-px text-[9.5px] font-semibold tracking-wide text-[#f7c46c] uppercase">
                Sample data
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[12px] text-ink-3">
            Portfolio-wide signals extracted from recorded customer conversations.
          </p>
        </div>
        <Link to={path('/deals')} className="btn btn-ghost">
          Open pipeline
          <ArrowUpRight className="size-3.5" />
        </Link>
      </div>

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
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard
              label="Value at risk"
              value={formatCompact(atRiskValue)}
              hint={`${atRisk.length} deals marked at risk`}
              tone="bad"
              icon={CircleAlert}
              loading={loading}
            />
            <StatCard
              label="Open objections"
              value={openObjections.length || '—'}
              hint="blocking committee approval"
              icon={BrainCircuit}
              loading={loading}
            />
            <StatCard
              label="Unresolved concerns"
              value={openConcerns.length || '—'}
              hint={`across ${new Set(openConcerns.map((c) => c.dealId)).size} accounts`}
              icon={ShieldAlert}
              loading={loading}
            />
            <StatCard
              label="Memory sync"
              value={syncRate === null ? '—' : `${syncRate}%`}
              hint={
                interactions.length
                  ? `${pending + failed} interactions need attention`
                  : 'not exposed by the current endpoint'
              }
              tone="brand"
              icon={Database}
              loading={loading}
            />
          </div>

          <div className="grid gap-3 xl:grid-cols-12">
            <SectionCard
              title="Deals needing attention"
              className="xl:col-span-8"
              action={<Badge tone={attention.length ? 'bad' : 'good'} dot>{attention.length} deals</Badge>}
            >
              {loading ? (
                <div className="space-y-2 p-4">
                  <Skeleton className="h-16" />
                  <Skeleton className="h-16" />
                  <Skeleton className="h-16" />
                </div>
              ) : attention.length === 0 ? (
                <EmptyState
                  icon={CircleAlert}
                  title="Nothing needs attention"
                  description="No deal is currently marked at risk or stalled."
                />
              ) : (
                <ul className="divide-y divide-line/70">
                  {attention.map((deal) => {
                    const dealObjections = openObjections.filter((o) => o.dealId === deal.id)
                    const dealConcerns = openConcerns.filter((c) => c.dealId === deal.id)
                    return (
                      <li key={deal.id} className="row-hover">
                        <Link to={path(`/deals/${deal.id}`)} className="block px-4 py-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span className="flex size-7 shrink-0 items-center justify-center rounded-[6px] border border-line bg-[#15181c] text-[9.5px] font-semibold text-ink-2">
                                {deal.company.slice(0, 2).toUpperCase()}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-[12.5px] font-medium text-ink">{deal.company}</p>
                                <p className="text-[10.5px] text-ink-3">
                                  {deal.owner} · last interaction {formatRelative(deal.lastInteractionAt)}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="num text-[12px] text-ink-2">{formatCompact(deal.value)}</span>
                              <Badge tone={stageTone(deal.stage)}>{deal.stage}</Badge>
                              <Badge tone={statusTone(deal.status)} dot>
                                {deal.status}
                              </Badge>
                            </div>
                          </div>

                          {deal.summary && (
                            <p className="mt-1.5 line-clamp-2 text-[11.5px] leading-relaxed text-ink-3">
                              {deal.summary}
                            </p>
                          )}

                          {(dealObjections.length > 0 || dealConcerns.length > 0) && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              {dealObjections.slice(0, 2).map((o) => (
                                <span
                                  key={o.id}
                                  className="inline-flex max-w-full items-center gap-1 rounded border border-[#3a2026] bg-[#17100f] px-1.5 py-0.5 text-[10px] text-[#fb9aa6]"
                                >
                                  <CircleAlert className="size-2.5 shrink-0" />
                                  <span className="truncate">{o.label}</span>
                                </span>
                              ))}
                              {dealObjections.length > 2 && (
                                <span className="text-[10px] text-ink-3">+{dealObjections.length - 2} more</span>
                              )}
                              {dealObjections.length === 0 &&
                                dealConcerns.slice(0, 2).map((c) => (
                                  <span key={c.id} className="chip">
                                    {c.label}
                                  </span>
                                ))}
                            </div>
                          )}
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )}
            </SectionCard>

            <div className="space-y-3 xl:col-span-4">
              <SectionCard title="Recurring concerns" action={<span className="text-[10px] text-ink-3">open only</span>}>
                {loading ? (
                  <div className="space-y-2 p-4">
                    <Skeleton className="h-10" />
                    <Skeleton className="h-10" />
                    <Skeleton className="h-10" />
                  </div>
                ) : byCategory.length === 0 ? (
                  <EmptyState
                    icon={Sparkles}
                    title="No concern clusters"
                    description={
                      isDemo
                        ? 'Concerns appear once interactions mention risk or compliance.'
                        : 'Concern aggregation needs GET /api/intelligence — see docs/API_CONTRACT.md.'
                    }
                  />
                ) : (
                  <ul className="divide-y divide-line/70">
                    {byCategory.map(([category, items]) => {
                      const Icon = CATEGORY_ICON[category] ?? Sparkles
                      const companies = [
                        ...new Set(
                          items.map((c) => deals.find((d) => d.id === c.dealId)?.company).filter(Boolean),
                        ),
                      ]
                      return (
                        <li key={category} className="px-4 py-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink">
                              <Icon className="size-3.5 text-ink-3" />
                              {CATEGORY_LABEL[category] ?? category}
                            </span>
                            <span className="num rounded border border-line bg-[#14171b] px-1.5 text-[10px] text-ink-3">
                              {items.length}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-ink-3">
                            {companies.join(' · ')}
                          </p>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </SectionCard>

              <SectionCard title="Memory health" action={<Database className="size-3.5 text-ink-3" />}>
                <div className="p-4">
                  {interactions.length === 0 ? (
                    <p className="text-[11.5px] leading-relaxed text-ink-3">
                      Interaction sync data is not exposed by the current endpoint. It appears when
                      <span className="font-mono text-[10.5px] text-ink-2"> /api/intelligence </span>
                      returns interactions.
                    </p>
                  ) : (
                    <>
                      <div className="flex h-1.5 overflow-hidden rounded-full bg-[#1a1e23]">
                        <div className="bg-good" style={{ width: `${(synced / interactions.length) * 100}%` }} />
                        <div className="bg-warn" style={{ width: `${(pending / interactions.length) * 100}%` }} />
                        <div className="bg-bad" style={{ width: `${(failed / interactions.length) * 100}%` }} />
                      </div>
                      <div className="mt-3 space-y-1.5 text-[11px]">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-ink-2">
                            <span className="size-1.5 rounded-full bg-good" /> Synced
                          </span>
                          <span className="num text-ink">{synced}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-ink-2">
                            <span className="size-1.5 rounded-full bg-warn" /> Pending
                          </span>
                          <span className="num text-ink">{pending}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-ink-2">
                            <span className="size-1.5 rounded-full bg-bad" /> Failed
                          </span>
                          <span className="num text-ink">{failed}</span>
                        </div>
                      </div>
                      <p className="mt-3 border-t border-line pt-2 text-[10px] text-ink-3">
                        Last captured {formatDate(interactions[0]?.date)}
                      </p>
                    </>
                  )}
                </div>
              </SectionCard>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
