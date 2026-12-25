import { useMemo } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { cx, formatCompact, formatCurrency } from '../lib/format'
import { useTheme } from '../lib/useTheme'

function useChartPalette() {
  return useTheme().theme.chart
}

function getStageColors(palette) {
  return {
    Discovery: palette.c4,
    Qualification: palette.c6,
    Proposal: palette.c1,
    Negotiation: palette.c3,
    'Closed Won': palette.c2,
    'Closed Lost': palette.c5,
  }
}

function getStatusColors(palette) {
  return {
    'On Track': palette.c2,
    Won: palette.c2,
    'At Risk': palette.c5,
    Lost: palette.c5,
    Stalled: palette.c3,
    New: palette.c1,
  }
}

function TooltipCard({ title, rows = [] }) {
  return (
    <div className="popover min-w-[160px] px-3 py-2.5 text-[12.5px]">
      {title && <p className="mb-1.5 font-display text-[13px] font-semibold text-ink">{title}</p>}
      <div className="space-y-1">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-ink-2">
              {r.color && <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: r.color }} />}
              {r.label}
            </span>
            <span className="num font-medium text-ink">{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function LegendList({ items = [], formatValue }) {
  return (
    <ul className="mt-3 space-y-2">
      {items.map((item) => (
        <li key={item.name} className="flex items-center justify-between gap-3 text-[13px]">
          <span className="flex min-w-0 items-center gap-2 text-ink-2">
            <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
            <span className="truncate">{item.name}</span>
          </span>
          <span className="num shrink-0 font-medium text-ink">
            {formatValue ? formatValue(item) : item.value}
          </span>
        </li>
      ))}
    </ul>
  )
}

/* ----------------------------------------------------- pipeline bar chart */

export function PipelineBarChart({ data = [] }) {
  const palette = useChartPalette()
  const stageColors = getStageColors(palette)

  return (
    <div className="h-[240px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 2 }} barCategoryGap="24%">
          <CartesianGrid vertical={false} stroke={palette.grid} strokeDasharray="3 3" />
          <XAxis
            dataKey="stage"
            axisLine={false}
            tickLine={false}
            tick={{ fill: palette.ink3, fontSize: 12 }}
            dy={6}
            interval={0}
            tickFormatter={(v) => (v === 'Qualification' ? 'Qual.' : v === 'Closed Won' ? 'Won' : v === 'Closed Lost' ? 'Lost' : v)}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            width={62}
            tick={{ fill: palette.ink3, fontSize: 12 }}
            tickFormatter={(v) => formatCompact(v)}
          />
          <Tooltip
            cursor={{ fill: palette.raised, opacity: 0.55 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null
              const row = payload[0].payload
              return (
                <TooltipCard
                  title={row.stage}
                  rows={[
                    { label: 'Value', value: formatCurrency(row.value), color: stageColors[row.stage] || palette.c1 },
                    { label: 'Deals', value: row.count },
                  ]}
                />
              )
            }}
          />
          <Bar dataKey="value" radius={[8, 8, 2, 2]} maxBarSize={52}>
            {data.map((entry) => (
              <Cell key={entry.stage} fill={stageColors[entry.stage] || palette.c1} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/* ----------------------------------------------------- status donut chart */

export function StatusDonutChart({ deals = [] }) {
  const palette = useChartPalette()

  const items = useMemo(() => {
    const colorMap = getStatusColors(palette)
    const counts = new Map()
    for (const d of deals) {
      const key = d.status || 'New'
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return [...counts.entries()]
      .map(([name, value]) => ({ name, value, color: colorMap[name] || palette.c6 }))
      .sort((a, b) => b.value - a.value)
  }, [deals, palette])

  const total = deals.length

  return (
    <div className="flex flex-col items-center sm:flex-row sm:items-center sm:gap-5">
      <div className="relative h-[190px] w-[190px] shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={items}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={58}
              outerRadius={82}
              paddingAngle={items.length > 1 ? 3 : 0}
              stroke="none"
            >
              {items.map((item) => (
                <Cell key={item.name} fill={item.color} />
              ))}
            </Pie>
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null
                const row = payload[0].payload
                const pct = total ? Math.round((row.value / total) * 100) : 0
                return (
                  <TooltipCard
                    title={row.name}
                    rows={[
                      { label: 'Deals', value: row.value, color: row.color },
                      { label: 'Share', value: `${pct}%` },
                    ]}
                  />
                )
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="num font-display text-[28px] leading-none font-semibold text-ink">{total}</span>
          <span className="mt-1 text-[12px] text-ink-3">deals</span>
        </div>
      </div>
      <div className="w-full min-w-0 flex-1">
        <LegendList
          items={items}
          formatValue={(item) => `${item.value} (${total ? Math.round((item.value / total) * 100) : 0}%)`}
        />
      </div>
    </div>
  )
}

/* --------------------------------------------------- activity type chart */

export function ActivityTypeChart({ interactions = [] }) {
  const palette = useChartPalette()
  const rows = useMemo(() => {
    const map = new Map([
      ['Call', { type: 'Call', count: 0, color: palette.c4 }],
      ['Meeting', { type: 'Meeting', count: 0, color: palette.c1 }],
      ['Email', { type: 'Email', count: 0, color: palette.c3 }],
      ['Note', { type: 'Note', count: 0, color: palette.c2 }],
    ])
    for (const item of interactions) {
      const t = (item.type || 'note').toLowerCase()
      const label = t === 'call' ? 'Call' : t === 'meeting' ? 'Meeting' : t === 'email' ? 'Email' : 'Note'
      map.get(label).count += 1
    }
    return [...map.values()]
  }, [interactions, palette])

  return (
    <div className="h-[190px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 10, right: 12, left: -12, bottom: 2 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke={palette.grid} strokeDasharray="3 3" />
          <XAxis dataKey="type" axisLine={false} tickLine={false} tick={{ fill: palette.ink3, fontSize: 12 }} dy={6} />
          <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: palette.ink3, fontSize: 12 }} />
          <Tooltip
            cursor={{ fill: palette.raised, opacity: 0.55 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null
              const row = payload[0].payload
              return (
                <TooltipCard
                  title={`${row.type}s`}
                  rows={[{ label: 'Interactions', value: row.count, color: row.color }]}
                />
              )
            }}
          />
          <Bar dataKey="count" radius={[8, 8, 2, 2]} maxBarSize={48}>
            {rows.map((entry) => (
              <Cell key={entry.type} fill={entry.color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/* ----------------------------------------------------- memory sync donut */

export function MemorySyncDonut({ synced = 0, pending = 0, failed = 0, notConfigured = 0 }) {
  const palette = useChartPalette()
  const externalTotal = synced + pending + failed
  const total = externalTotal + notConfigured
  const raw = [
    { name: 'Synced', value: synced, color: palette.c2 },
    { name: 'Pending', value: pending, color: palette.c3 },
    { name: 'Failed', value: failed, color: palette.c5 },
    { name: 'Not configured', value: notConfigured, color: palette.c6 },
  ]
  const activeSlices = raw.filter((r) => r.value > 0)
  const syncPct = externalTotal ? Math.round((synced / externalTotal) * 100) : null

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative h-[180px] w-[180px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={activeSlices.length ? activeSlices : [{ name: 'Empty', value: 1, color: palette.line }]}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={56}
              outerRadius={78}
              paddingAngle={activeSlices.length > 1 ? 3 : 0}
              stroke="none"
            >
              {(activeSlices.length ? activeSlices : [{ name: 'Empty', value: 1, color: palette.line }]).map((item) => (
                <Cell key={item.name} fill={item.color} />
              ))}
            </Pie>
            {activeSlices.length > 0 && (
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null
                  const row = payload[0].payload
                  return (
                    <TooltipCard
                      title={row.name}
                      rows={[
                        { label: 'Interactions', value: row.value, color: row.color },
                        { label: 'Share', value: `${total ? Math.round((row.value / total) * 100) : 0}%` },
                      ]}
                    />
                  )
                }}
              />
            )}
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="num font-display text-[26px] leading-none font-semibold text-ink">
            {syncPct === null ? '—' : `${syncPct}%`}
          </span>
          <span className="mt-1 text-[11.5px] text-ink-3">
            {syncPct === null ? 'not configured' : 'synced'}
          </span>
        </div>
      </div>
      <div className="w-full">
        <LegendList items={raw.filter((r) => r.name !== 'Not configured' || r.value > 0)} />
      </div>
    </div>
  )
}

/* ----------------------------------------------------- concerns bar chart */

export function ConcernsCategoryChart({ data = [] }) {
  const palette = useChartPalette()
  const colors = [palette.c1, palette.c5, palette.c3, palette.c4, palette.c2, palette.c6]
  const rows = data.map((entry, idx) => ({ ...entry, color: colors[idx % colors.length] }))

  return (
    <div style={{ height: Math.max(180, rows.length * 44) }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 18, left: 4, bottom: 4 }} barCategoryGap="24%">
          <CartesianGrid horizontal={false} stroke={palette.grid} strokeDasharray="3 3" />
          <XAxis type="number" allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: palette.ink3, fontSize: 12 }} />
          <YAxis
            type="category"
            dataKey="label"
            width={116}
            axisLine={false}
            tickLine={false}
            tick={{ fill: palette.ink2, fontSize: 12 }}
          />
          <Tooltip
            cursor={{ fill: palette.raised, opacity: 0.5 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null
              const row = payload[0].payload
              return (
                <TooltipCard
                  title={row.fullLabel || row.label}
                  rows={[
                    { label: 'Open concerns', value: row.count, color: row.color },
                    { label: 'Deals', value: row.dealsCount },
                  ]}
                />
              )
            }}
          />
          <Bar dataKey="count" radius={[0, 7, 7, 0]} maxBarSize={22}>
            {rows.map((entry) => (
              <Cell key={entry.category} fill={entry.color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/* ------------------------------------------------ risk exposure bar chart */

export function RiskExposureChart({ deals = [] }) {
  const palette = useChartPalette()
  const rows = useMemo(
    () =>
      deals
        .slice(0, 6)
        .map((d) => ({
          id: d.id,
          company: d.company.length > 18 ? `${d.company.slice(0, 16)}…` : d.company,
          fullName: d.company,
          value: Number(d.value) || 0,
          status: d.status,
          color: d.status === 'At Risk' ? palette.c5 : palette.c3,
        })),
    [deals, palette],
  )

  return (
    <div style={{ height: Math.max(200, rows.length * 46) }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 18, left: 4, bottom: 4 }} barCategoryGap="24%">
          <CartesianGrid horizontal={false} stroke={palette.grid} strokeDasharray="3 3" />
          <XAxis
            type="number"
            axisLine={false}
            tickLine={false}
            tick={{ fill: palette.ink3, fontSize: 12 }}
            tickFormatter={(v) => formatCompact(v)}
          />
          <YAxis
            type="category"
            dataKey="company"
            width={132}
            axisLine={false}
            tickLine={false}
            tick={{ fill: palette.ink2, fontSize: 12 }}
          />
          <Tooltip
            cursor={{ fill: palette.raised, opacity: 0.5 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null
              const row = payload[0].payload
              return (
                <TooltipCard
                  title={row.fullName}
                  rows={[
                    { label: 'Value', value: formatCurrency(row.value), color: row.color },
                    { label: 'Status', value: row.status },
                  ]}
                />
              )
            }}
          />
          <Bar dataKey="value" radius={[0, 7, 7, 0]} maxBarSize={24}>
            {rows.map((entry) => (
              <Cell key={entry.id} fill={entry.color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/* ----------------------------------------------------- health ring gauge */

export function HealthRingGauge({ score, size = 58, className = '' }) {
  const palette = useChartPalette()
  const known = typeof score === 'number' && Number.isFinite(score)
  const clamped = known ? Math.max(0, Math.min(100, Math.round(score))) : 0
  const fill = !known ? palette.ink3 : clamped >= 70 ? palette.c2 : clamped >= 45 ? palette.c3 : palette.c5
  const stroke = Math.max(5, Math.round(size * 0.11))
  const r = (size - stroke) / 2
  const circumference = 2 * Math.PI * r
  const offset = circumference * (1 - (known ? clamped / 100 : 0))

  return (
    <div
      className={cx('relative shrink-0', className)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={known ? `Deal health score ${clamped} out of 100` : 'Deal health score not scored'}
    >
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={palette.line} strokeWidth={stroke} />
        {known && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={fill}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
          />
        )}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <span className="num text-[14px] font-semibold text-ink">{known ? clamped : '—'}</span>
      </div>
    </div>
  )
}
