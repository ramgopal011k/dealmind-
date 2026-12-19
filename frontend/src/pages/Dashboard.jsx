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
  Plus,
  Sparkles,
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

const TYPE_ICON = { call: Phone, meeting: Users, email: Mail, note: MessageSquare, demo: Sparkles }

const STAGE_COLOR = {
  Discovery: 'bg-[#3b424c]',
  Qualification: 'bg-[#4c5462]',
  Proposal: 'bg-[#6d63c8]',
  Negotiation: 'bg-[#8b7cff]',
  'Closed Won': 'bg-[#3ddc97]',
  'Closed Lost': 'bg-[#f76d7f]',
}

function MetricCard({ label, value, hint, icon: Icon, tone = 'neutral', loading }) {
  return (
    <div className="card group px-4 py-3.5 transition-colors hover:border-line-2">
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
        <>
          <Skeleton className="mt-3 h-7 w-24" />
          <Skeleton className="mt-2 h-2.5 w-32" />
        </>
      ) : (
        <>
          <p className="num mt-2.5 text-[26px] leading-none font-semibold tracking-[-0.04em] text-ink">{value}</p>
          <p className="mt-2 text-[11px] text-ink-3">{hint}</p>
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
      className="row-hover grid grid-cols-[1fr_auto] items-center gap-3 border-b border-line/70 px-4 py-2.5 last:border-b-0 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,0.9fr)_minmax(0,0.8fr)_auto]"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-[6px] border border-line bg-[#15181c] text-[9.5px] font-semibold text-ink-2">
          {deal.company.slice(0, 2).toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="truncate text-[12.5px] font-medium text-ink">{deal.company}</p>
          <p className="truncate text-[10.5px] text-ink-3 sm:hidden">
            {formatCompact(deal.value)} · {deal.stage}
          </p>
        </div>
      </div>
      <p className="num hidden text-[12px] text-ink-2 sm:block">{formatCurrency(deal.value)}</p>
      <div className="hidden sm:block">
        <Badge tone={stageTone(deal.stage)}>{deal.stage}</Badge>
      </div>
      <div className="flex items-center justify-end gap-2">
        <Badge tone={statusTone(deal.status)} dot>
          {deal.status}
        </Badge>
        <span className="hidden text-[10.5px] text-ink-3 lg:inline">{formatRelative(deal.lastInteractionAt)}</span>
      </div>
    </Link>
  )
}

export default function Dashboard() {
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
  const pipelineValue =
    metrics.pipelineValue || openDeals.reduce((sum, d) => sum + (d.value || 0), 0)
  const atRisk = deals.filter((d) => d.status === 'At Risk')
  const atRiskValue = atRisk.reduce((sum, d) => sum + (d.value || 0), 0)
  const newThisMonth = deals.filter((d) => {
    if (!d.createdAt) return false
    const created = new Date(d.createdAt)
    const now = new Date()
    return created.getMonth() === now.getMonth() && created.getFullYear() === now.getFullYear()
  }).length
  const maxStageValue = Math.max(1, ...pipeline.map((p) => p.value || 0))
  const today = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

  return (
    <div className="mx-auto max-w-[1440px] space-y-4">
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[20px] font-semibold tracking-[-0.025em] text-ink">Dashboard</h1>
            {isDemo && (
              <span className="rounded border border-[#4a3a17] bg-[#1c1709] px-1.5 py-px text-[9.5px] font-semibold tracking-wide text-[#f7c46c] uppercase">
                Sample data
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[12px] text-ink-3">
            {today} · {openDeals.length} active deals · {formatCompact(pipelineValue)} in pipeline
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link to={path('/deals')} className="btn btn-ghost">
            View all deals
            <ArrowUpRight className="size-3.5" />
          </Link>
          <button type="button" onClick={() => navigate(path('/deals?new=1'))} className="btn btn-primary">
            <Plus className="size-3.5" />
            New deal
          </button>
        </div>
      </div>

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
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <MetricCard
              label="Total deals"
              value={metrics.totalDeals ?? deals.length}
              hint={`${newThisMonth} created this month`}
              icon={Building2}
              loading={loading}
            />
            <MetricCard
              label="Pipeline value"
              value={formatCompact(pipelineValue)}
              hint={`${openDeals.length} open deals`}
              icon={TrendingUp}
              loading={loading}
            />
            <MetricCard
              label="At-risk deals"
              value={metrics.atRiskDeals ?? atRisk.length}
              hint={`${formatCompact(atRiskValue)} exposed`}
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

          <div className="grid gap-3 xl:grid-cols-12">
            {/* recent deals */}
            <SectionCard
              title="Recent deals"
              className="xl:col-span-8"
              action={
                <Link to={path('/deals')} className="text-[11px] font-medium text-ink-3 transition-colors hover:text-ink">
                  All deals →
                </Link>
              }
            >
              {loading ? (
                <div className="p-4">
                  <SkeletonRows rows={5} />
                </div>
              ) : deals.length === 0 ? (
                <EmptyState
                  icon={Building2}
                  title="No deals yet"
                  description="Create your first deal to start capturing conversations, concerns and briefings."
                  action={
                    <button type="button" className="btn btn-primary" onClick={() => navigate(path('/deals?new=1'))}>
                      <Plus className="size-3.5" />
                      New deal
                    </button>
                  }
                />
              ) : (
                <div>
                  <div className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,0.9fr)_minmax(0,0.8fr)_auto] gap-3 border-b border-line px-4 py-1.5 sm:grid">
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

            {/* pipeline */}
            <SectionCard title="Sales pipeline" className="xl:col-span-4" action={<Badge tone="neutral">Q4 FY26</Badge>}>
              <div className="space-y-3 p-4">
                {loading ? (
                  Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-8" />)
                ) : pipeline.length === 0 ? (
                  <EmptyState icon={Handshake} title="No pipeline data" description="Stage breakdown appears once deals exist." />
                ) : (
                  pipeline.map((stage) => (
                    <div key={stage.stage}>
                      <div className="mb-1.5 flex items-baseline justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-[11.5px] text-ink-2">
                          <span className={cx('size-1.5 rounded-full', STAGE_COLOR[stage.stage] ?? 'bg-ink-3')} />
                          {stage.stage}
                        </span>
                        <span className="num text-[11px] text-ink-3">
                          {stage.count} · {formatCompact(stage.value)}
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-[#15181c]">
                        <div
                          className={cx('h-full rounded-full transition-[width] duration-500', STAGE_COLOR[stage.stage] ?? 'bg-ink-3')}
                          style={{ width: `${Math.max(3, ((stage.value || 0) / maxStageValue) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))
                )}
                {!loading && pipeline.length > 0 && (
                  <div className="mt-1 flex items-center justify-between border-t border-line pt-3">
                    <span className="text-[11px] text-ink-3">Weighted pipeline</span>
                    <span className="num text-[12px] font-medium text-ink">{formatCompact(pipelineValue)}</span>
                  </div>
                )}
              </div>
            </SectionCard>

            {/* recent interactions */}
            <SectionCard
              title="Recent customer interactions"
              className="xl:col-span-7"
              action={<span className="text-[10.5px] text-ink-3">synced to memory</span>}
            >
              {loading ? (
                <div className="p-4">
                  <SkeletonRows rows={4} />
                </div>
              ) : interactions.length === 0 ? (
                <EmptyState icon={MessageSquare} title="No interactions captured" description="Notes, calls and emails will appear here once logged against a deal." />
              ) : (
                <ul>
                  {interactions.slice(0, 5).map((item) => {
                    const Icon = TYPE_ICON[item.type] ?? MessageSquare
                    return (
                      <li key={item.id} className="border-b border-line/70 last:border-b-0">
                        <Link
                          to={path(`/deals/${item.dealId}`)}
                          className="row-hover flex items-start gap-3 px-4 py-2.5"
                        >
                          <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border border-line bg-[#15181c]">
                            <Icon className="size-3 text-ink-2" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline justify-between gap-2">
                              <span className="truncate text-[12px] font-medium text-ink">
                                {item.title || interactionLabel(item.type)}
                              </span>
                              <span className="shrink-0 text-[10px] text-ink-3">{formatRelative(item.date)}</span>
                            </span>
                            <span className="mt-0.5 line-clamp-1 block text-[11.5px] text-ink-3">{item.content}</span>
                            <span className="mt-1 flex items-center gap-1.5">
                              <span className="text-[10px] text-ink-3">{item.company || 'Deal'}</span>
                              <span className="text-[#2b3138]">·</span>
                              <span className="font-mono text-[9.5px] text-ink-3">{item.id}</span>
                            </span>
                          </span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )}
            </SectionCard>

            {/* at risk */}
            <SectionCard
              title="At-risk opportunities"
              className="xl:col-span-5"
              action={
                atRisk.length > 0 && (
                  <Badge tone="bad" dot>
                    {atRisk.length}
                  </Badge>
                )
              }
            >
              {loading ? (
                <div className="space-y-2 p-4">
                  <Skeleton className="h-16" />
                  <Skeleton className="h-16" />
                </div>
              ) : atRisk.length === 0 ? (
                <EmptyState icon={CircleAlert} title="No deals at risk" description="Every open deal is currently on track." />
              ) : (
                <ul>
                  {atRisk.slice(0, 4).map((deal) => (
                    <li key={deal.id} className="border-b border-line/70 last:border-b-0">
                      <Link to={path(`/deals/${deal.id}`)} className="row-hover block px-4 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-[12.5px] font-medium text-ink">{deal.company}</p>
                          <span className="num shrink-0 text-[11.5px] text-ink-2">{formatCompact(deal.value)}</span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-ink-3">{deal.summary}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <Badge tone={stageTone(deal.stage)}>{deal.stage}</Badge>
                          {typeof deal.openObjections === 'number' && deal.openObjections > 0 && (
                            <span className="text-[10px] text-[#fb9aa6]">{deal.openObjections} open objections</span>
                          )}
                          <span className="ml-auto text-[10px] text-ink-3">{formatDateShort(deal.lastInteractionAt)}</span>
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
