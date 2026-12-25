import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowUpRight,
  Building2,
  CircleAlert,
  Clock3,
  Handshake,
  Mail,
  MessageSquare,
  Phone,
  PieChart as PieChartIcon,
  Plus,
  TrendingUp,
  Users,
} from 'lucide-react'
import { useAsync } from '../lib/useAsync'
import { useConnection } from '../lib/useConnection'
import {
  cx,
  formatCompact,
  formatCurrency,
  formatDateShort,
  formatRelative,
  interactionLabel,
  stageTone,
  statusTone,
} from '../lib/format'
import { Badge, EmptyState, ErrorState, SectionCard, Skeleton, SkeletonRows } from '../components/primitives'
import { ActivityTypeChart, PipelineBarChart, StatusDonutChart } from '../components/Charts'

const TYPE_ICON = { call: Phone, meeting: Users, email: Mail, note: MessageSquare }

function MetricCard({ label, value, hint, icon: Icon, tone = 'neutral', loading }) {
  return (
    <div className="card group px-5 py-4 transition-colors hover:border-line-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-medium text-ink-3">{label}</p>
        <span
          className={cx(
            'flex size-8 items-center justify-center rounded-lg border',
            tone === 'bad'
              ? 'border-bad-border bg-bad-soft text-bad-ink'
              : tone === 'brand'
                ? 'border-brand-border bg-brand-soft text-brand-2'
                : tone === 'good'
                  ? 'border-good-border bg-good-soft text-good-ink'
                  : 'border-line bg-raised text-ink-2',
          )}
        >
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>
      {loading ? (
        <>
          <Skeleton className="mt-3.5 h-8 w-28" />
          <Skeleton className="mt-2.5 h-3 w-36" />
        </>
      ) : (
        <>
          <p
            className={cx(
              'num mt-3 text-[28px] leading-none font-semibold tracking-[-0.035em]',
              tone === 'bad' ? 'text-bad-ink' : 'text-ink',
            )}
          >
            {value}
          </p>
          <p className="mt-2 text-[12.5px] text-ink-3">{hint}</p>
        </>
      )}
    </div>
  )
}

function DealRow({ deal }) {
  const { path } = useConnection()
  return (
    <Link
      to={path(`/deals/${deal.id}`)}
      className="row-hover grid grid-cols-[1fr_auto] items-center gap-3 border-b border-line/75 px-5 py-3 last:border-b-0 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,0.9fr)_minmax(0,0.85fr)_auto]"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-raised text-[11.5px] font-semibold text-ink-2">
          {deal.company.slice(0, 2).toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="truncate text-[14px] font-semibold text-ink">{deal.company}</p>
          <p className="truncate text-[12px] text-ink-3 sm:hidden">
            {formatCompact(deal.value)} · {deal.stage}
          </p>
          <p className="hidden truncate text-[12px] text-ink-3 sm:block">{deal.owner}</p>
        </div>
      </div>
      <p className="num hidden text-[13.5px] font-medium text-ink-2 sm:block">{formatCurrency(deal.value)}</p>
      <div className="hidden sm:block">
        <Badge tone={stageTone(deal.stage)}>{deal.stage}</Badge>
      </div>
      <div className="flex items-center justify-end gap-2.5">
        <Badge tone={statusTone(deal.status)} dot>
          {deal.status}
        </Badge>
        <span className="hidden text-[12px] text-ink-3 lg:inline">{formatRelative(deal.lastInteractionAt)}</span>
      </div>
    </Link>
  )
}

export default function Dashboard({ embedded = false } = {}) {
  const navigate = useNavigate()
  const { isDemo, mode, path, api: { getDashboard } } = useConnection()
  const { status, data, error, reload } = useAsync(getDashboard, [mode])

  const loading = status === 'loading' && !data
  const failed = status === 'error'

  const deals = data?.deals ?? []
  const metrics = data?.metrics ?? {}
  const pipeline = data?.pipeline ?? []
  const interactions = data?.interactions ?? []

  const openDeals = deals.filter((d) => !['Closed Won', 'Closed Lost'].includes(d.stage))
  const pipelineValue = metrics.pipelineValue ?? openDeals.reduce((sum, d) => sum + (d.value || 0), 0)
  const atRisk = deals.filter((d) => d.status === 'At Risk')
  const atRiskCount = metrics.atRiskDeals ?? atRisk.length
  const valueAtRisk = metrics.valueAtRisk ?? atRisk.reduce((sum, d) => sum + (d.value || 0), 0)
  const priorityDeals = (Array.isArray(data?.priorityDeals) ? data.priorityDeals : atRisk).slice(0, 4)

  const newThisMonth = deals.filter((d) => {
    if (!d.createdAt) return false
    const created = new Date(d.createdAt)
    const now = new Date()
    return created.getMonth() === now.getMonth() && created.getFullYear() === now.getFullYear()
  }).length

  const today = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

  return (
    <div className={embedded ? 'space-y-5' : 'mx-auto max-w-[1440px] space-y-5'}>
      {!embedded && (
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-[26px] leading-tight font-bold tracking-[-0.03em] text-ink">
                Dashboard
              </h1>
              {isDemo && <span className="sample-tag">Sample data</span>}
            </div>
            <p className="mt-1 text-[13.5px] text-ink-3">
              {today} · {openDeals.length} open deals · {formatCompact(pipelineValue)} active pipeline
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <Link to={path('/deals')} className="btn btn-ghost">
              View all deals
              <ArrowUpRight className="size-4" />
            </Link>
            <button type="button" onClick={() => navigate(path('/deals?new=1'))} className="btn btn-primary">
              <Plus className="size-4" />
              New deal
            </button>
          </div>
        </div>
      )}

      {failed ? (
        <div className="card">
          <ErrorState
            title="Could not load the dashboard"
            message={error?.message || 'The backend did not return dashboard data.'}
            onRetry={reload}
          />
        </div>
      ) : (
        <>
          {/* metrics */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Total deals"
              value={metrics.totalDeals ?? deals.length}
              hint={`${newThisMonth} created this month`}
              icon={Building2}
              loading={loading}
            />
            <MetricCard
              label="Open pipeline"
              value={formatCompact(pipelineValue)}
              hint={`${openDeals.length} active opportunities`}
              icon={TrendingUp}
              tone="good"
              loading={loading}
            />
            <MetricCard
              label="Value at risk"
              value={formatCompact(valueAtRisk)}
              hint={`${atRiskCount} deal${atRiskCount === 1 ? '' : 's'} marked At Risk`}
              icon={CircleAlert}
              tone="bad"
              loading={loading}
            />
            <MetricCard
              label="Recent activity"
              value={metrics.recentActivity ?? interactions.length}
              hint="interactions in the last 7 days"
              icon={Clock3}
              tone="brand"
              loading={loading}
            />
          </div>

          {/* primary charts */}
          <div className="grid gap-4 xl:grid-cols-12">
            <SectionCard
              title="Pipeline by stage"
              subtitle="Deal value distribution across active and closed stages"
              className="xl:col-span-7"
              bodyClassName="p-5"
              action={
                !loading && (
                  <span className="num rounded-md border border-line bg-raised px-2.5 py-1 text-[12px] font-medium text-ink-2">
                    {formatCompact(pipelineValue)} open
                  </span>
                )
              }
            >
              {loading ? (
                <Skeleton className="h-[240px] w-full" />
              ) : pipeline.length === 0 ? (
                <EmptyState
                  icon={Handshake}
                  title="No pipeline data yet"
                  description="Stage value bars appear once you add deals to your workspace."
                />
              ) : (
                <PipelineBarChart data={pipeline} />
              )}
            </SectionCard>

            <SectionCard
              title="Deal status mix"
              subtitle="Share of deals by current status"
              className="xl:col-span-5"
              bodyClassName="flex items-center p-5"
              action={<PieChartIcon className="size-4 text-ink-3" aria-hidden="true" />}
            >
              {loading ? (
                <Skeleton className="h-[190px] w-full" />
              ) : deals.length === 0 ? (
                <EmptyState
                  icon={PieChartIcon}
                  title="No deals to chart"
                  description="Create your first deal to see portfolio status breakdown."
                />
              ) : (
                <StatusDonutChart deals={deals} />
              )}
            </SectionCard>
          </div>

          {/* deals + activity mix */}
          <div className="grid gap-4 xl:grid-cols-12">
            <SectionCard
              title="Recent deals"
              className="xl:col-span-8"
              action={
                <Link to={path('/deals')} className="text-[13px] font-medium text-brand-2 transition-colors hover:underline">
                  All deals →
                </Link>
              }
            >
              {loading ? (
                <div className="p-5">
                  <SkeletonRows rows={5} />
                </div>
              ) : deals.length === 0 ? (
                <EmptyState
                  icon={Building2}
                  title="No deals yet"
                  description="Create your first deal to capture interactions, concerns, and Briefs."
                  action={
                    <button type="button" className="btn btn-primary" onClick={() => navigate(path('/deals?new=1'))}>
                      <Plus className="size-4" />
                      New deal
                    </button>
                  }
                />
              ) : (
                <div>
                  <div className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,0.9fr)_minmax(0,0.85fr)_auto] gap-3 border-b border-line px-5 py-2.5 sm:grid">
                    <span className="eyebrow">Company</span>
                    <span className="eyebrow">Value</span>
                    <span className="eyebrow">Stage</span>
                    <span className="eyebrow text-right">Status</span>
                  </div>
                  {deals.slice(0, 6).map((deal) => (
                    <DealRow key={deal.id} deal={deal} />
                  ))}
                </div>
              )}
            </SectionCard>

            <SectionCard
              title="Recent interactions by type"
              subtitle={`From the ${interactions.length} latest captured records`}
              className="xl:col-span-4"
              bodyClassName="flex flex-col justify-center p-5"
            >
              {loading ? (
                <Skeleton className="h-[190px] w-full" />
              ) : interactions.length === 0 ? (
                <EmptyState
                  icon={MessageSquare}
                  title="No interactions yet"
                  description="Calls, meetings, emails, and notes show up here once logged."
                />
              ) : (
                <ActivityTypeChart interactions={interactions} />
              )}
            </SectionCard>
          </div>

          {/* activity feed + priority deals */}
          <div className="grid gap-4 xl:grid-cols-12">
            <SectionCard
              title="Recent customer interactions"
              className="xl:col-span-7"
              action={<span className="text-[12px] text-ink-3">Latest records</span>}
            >
              {loading ? (
                <div className="p-5">
                  <SkeletonRows rows={4} />
                </div>
              ) : interactions.length === 0 ? (
                <EmptyState
                  icon={MessageSquare}
                  title="No interactions captured"
                  description="Notes, calls, and emails appear here once logged against a deal."
                />
              ) : (
                <ul>
                  {interactions.slice(0, 5).map((item) => {
                    const Icon = TYPE_ICON[item.type] ?? MessageSquare
                    return (
                      <li key={item.id} className="border-b border-line/75 last:border-b-0">
                        <Link
                          to={path(`/deals/${item.dealId}`)}
                          className="row-hover flex items-start gap-3.5 px-5 py-3.5"
                        >
                          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-raised">
                            <Icon className="size-4 text-ink-2" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline justify-between gap-2">
                              <span className="truncate text-[14px] font-semibold text-ink">
                                {item.title || interactionLabel(item.type)}
                              </span>
                              <span className="shrink-0 text-[12px] text-ink-3">{formatRelative(item.date)}</span>
                            </span>
                            <span className="mt-0.5 line-clamp-1 block text-[13px] text-ink-2">{item.content}</span>
                            <span className="mt-1.5 flex items-center gap-2 text-[12px] text-ink-3">
                              <span>{item.company || 'Deal'}</span>
                              <span className="text-line-2">·</span>
                              <span>{interactionLabel(item.type)}</span>
                            </span>
                          </span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )}
            </SectionCard>

            <SectionCard
              title="Priority deals"
              subtitle="Deals needing attention first"
              className="xl:col-span-5"
              action={
                priorityDeals.length > 0 && (
                  <Badge tone="bad" dot>
                    {priorityDeals.length}
                  </Badge>
                )
              }
            >
              {loading ? (
                <div className="space-y-3 p-5">
                  <Skeleton className="h-20" />
                  <Skeleton className="h-20" />
                </div>
              ) : priorityDeals.length === 0 ? (
                <EmptyState
                  icon={CircleAlert}
                  title="No priority deals"
                  description="Every open deal is currently on track."
                />
              ) : (
                <ul>
                  {priorityDeals.map((deal) => (
                    <li key={deal.id} className="border-b border-line/75 last:border-b-0">
                      <Link to={path(`/deals/${deal.id}`)} className="row-hover block px-5 py-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-[14px] font-semibold text-ink">{deal.company}</p>
                          <span className="num shrink-0 text-[13.5px] font-medium text-ink-2">
                            {formatCompact(deal.value)}
                          </span>
                        </div>
                        {deal.summary && (
                          <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-ink-3">{deal.summary}</p>
                        )}
                        {deal.reasons?.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {deal.reasons.slice(0, 2).map((reason, index) => (
                              <span
                                key={`${reason}-${index}`}
                                className="rounded-md border border-bad-border bg-bad-soft px-2 py-0.5 text-[11.5px] font-medium text-bad-ink"
                              >
                                {reason}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          <Badge tone={stageTone(deal.stage)}>{deal.stage}</Badge>
                          {typeof deal.openObjections === 'number' && deal.openObjections > 0 && (
                            <span className="text-[12px] font-medium text-bad-ink">
                              {deal.openObjections} open objection{deal.openObjections === 1 ? '' : 's'}
                            </span>
                          )}
                          <span className="ml-auto text-[12px] text-ink-3">
                            {formatDateShort(deal.lastInteractionAt)}
                          </span>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>
        </>
      )}
    </div>
  )
}
