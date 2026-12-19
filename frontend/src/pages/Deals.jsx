import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowDown,
  ArrowUp,
  Building2,
  ChevronRight,
  Plus,
  Search,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react'
import { useAsync } from '../lib/useAsync'
import { useConnection } from '../lib/useConnection'
import {
  STAGES,
  STATUSES,
  cx,
  formatCompact,
  formatCurrency,
  formatRelative,
  stageTone,
  statusTone,
} from '../lib/format'
import {
  Badge,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  SectionCard,
  Skeleton,
  Spinner,
  useToast,
} from '../components/primitives'

const FILTER_STAGES = ['All', 'Discovery', 'Proposal', 'Negotiation', 'Closed Won']

function CreateDealForm({ onClose }) {
  const { path, api: { createDeal } } = useConnection()
  const navigate = useNavigate()
  const { push } = useToast()
  const [values, setValues] = useState({ company: '', value: '', stage: 'Discovery', status: 'New' })
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState(null)

  const set = (key) => (e) => {
    setValues((v) => ({ ...v, [key]: e.target.value }))
    setErrors((prev) => ({ ...prev, [key]: undefined }))
  }

  const validate = () => {
    const next = {}
    if (!values.company.trim()) next.company = 'Company name is required.'
    const numeric = Number(String(values.value).replace(/[,\s₹]/g, ''))
    if (!values.value) next.value = 'Deal value is required.'
    else if (Number.isNaN(numeric) || numeric <= 0) next.value = 'Enter a value greater than zero.'
    setErrors(next)
    return Object.keys(next).length === 0
  }

  const submit = async (e) => {
    e.preventDefault()
    if (!validate()) return
    setSubmitting(true)
    setSubmitError(null)
    try {
      const created = await createDeal({
        company: values.company.trim(),
        value: Number(String(values.value).replace(/[,\s₹]/g, '')),
        stage: values.stage,
        status: values.status,
      })
      push({ title: 'Deal created', description: `${created.company} added to your pipeline.`, tone: 'success' })
      onClose()
      if (created.id) navigate(path(`/deals/${created.id}`))
    } catch (err) {
      setSubmitError(err.message || 'Could not create the deal.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <div className="space-y-3.5">
        <Field label="Company name" htmlFor="company" hint="The account this opportunity belongs to.">
          <input
            id="company"
            className="field"
            placeholder="e.g. Acme Technologies"
            value={values.company}
            onChange={set('company')}
            aria-invalid={Boolean(errors.company)}
            autoComplete="off"
          />
          {errors.company && <p className="text-[11px] text-[#fb9aa6]">{errors.company}</p>}
        </Field>

        <Field label="Deal value (INR)" htmlFor="value" hint="Whole rupees. Indian grouping is applied automatically.">
          <div className="relative">
            <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[13px] text-ink-3">
              ₹
            </span>
            <input
              id="value"
              className="field num pl-6"
              inputMode="numeric"
              placeholder="1500000"
              value={values.value}
              onChange={set('value')}
              aria-invalid={Boolean(errors.value)}
            />
          </div>
          {values.value && !errors.value && (
            <p className="text-[11px] text-ink-3">{formatCurrency(Number(String(values.value).replace(/[,\s₹]/g, '')) || 0)}</p>
          )}
          {errors.value && <p className="text-[11px] text-[#fb9aa6]">{errors.value}</p>}
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Stage" htmlFor="stage">
            <select id="stage" className="field" value={values.stage} onChange={set('stage')}>
              {STAGES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status" htmlFor="status">
            <select id="status" className="field" value={values.status} onChange={set('status')}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {submitError && (
          <div className="rounded-md border border-[#4d2229] bg-[#2a1417] px-2.5 py-2 text-[11.5px] text-[#fb9aa6]">
            {submitError}
          </div>
        )}
      </div>

      <div className="mt-5 flex items-center justify-end gap-2 border-t border-line pt-3.5">
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={submitting}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting ? <Spinner className="size-3.5" /> : <Plus className="size-3.5" />}
          {submitting ? 'Creating…' : 'Create deal'}
        </button>
      </div>
    </form>
  )
}

function SortHeader({ label, active, dir, onClick, className = '' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'inline-flex items-center gap-1 text-[10.5px] font-semibold tracking-[0.09em] uppercase transition-colors',
        active ? 'text-ink-2' : 'text-ink-3 hover:text-ink-2',
        className,
      )}
    >
      {label}
      {active && (dir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
    </button>
  )
}

export default function Deals() {
  const [params, setParams] = useSearchParams()
  const { isDemo, mode, path, api: { getDeals } } = useConnection()
  const [search, setSearch] = useState(params.get('search') ?? '')
  const [stage, setStage] = useState('All')
  const [status, setStatus] = useState('All')
  const [sort, setSort] = useState({ key: 'recent', dir: 'desc' })
  const [showCreate, setShowCreate] = useState(params.get('new') === '1')

  const { status: loadStatus, data, error, reload } = useAsync(() => getDeals(), [mode])

  useEffect(() => {
    if (params.get('new') === '1') setShowCreate(true)
    const q = params.get('search')
    if (q !== null && q !== search) setSearch(q)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params])

  useEffect(() => {
    const next = new URLSearchParams(params)
    if (search) next.set('search', search)
    else next.delete('search')
    if (next.toString() !== params.toString()) setParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  const closeCreate = () => {
    setShowCreate(false)
    const next = new URLSearchParams(params)
    next.delete('new')
    setParams(next, { replace: true })
  }

  const deals = useMemo(() => data ?? [], [data])
  const loading = loadStatus === 'loading' && !data
  const failed = loadStatus === 'error'

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    let list = deals.filter((d) => {
      if (q && !`${d.company} ${d.owner} ${d.industry}`.toLowerCase().includes(q)) return false
      if (stage !== 'All' && d.stage !== stage) return false
      if (status !== 'All' && d.status !== status) return false
      return true
    })
    list = [...list].sort((a, b) => {
      const dir = sort.dir === 'asc' ? 1 : -1
      if (sort.key === 'value') return (a.value - b.value) * dir
      if (sort.key === 'company') return a.company.localeCompare(b.company) * dir
      return (new Date(a.lastInteractionAt || 0) - new Date(b.lastInteractionAt || 0)) * dir
    })
    return list
  }, [deals, search, stage, status, sort])

  const toggleSort = (key) =>
    setSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }))

  const totalValue = filtered.reduce((sum, d) => sum + d.value, 0)
  const filtersActive = stage !== 'All' || status !== 'All' || Boolean(search)

  return (
    <div className="mx-auto max-w-[1440px] space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[20px] font-semibold tracking-[-0.025em] text-ink">Deals</h1>
            {isDemo && (
              <span className="rounded border border-[#4a3a17] bg-[#1c1709] px-1.5 py-px text-[9.5px] font-semibold tracking-wide text-[#f7c46c] uppercase">
                Sample data
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[12px] text-ink-3">
            {loading ? 'Loading pipeline…' : `${filtered.length} of ${deals.length} deals · ${formatCompact(totalValue)} total value`}
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setShowCreate(true)}>
          <Plus className="size-3.5" />
          New deal
        </button>
      </div>

      <SectionCard
        title={
          <span className="flex items-center gap-2">
            All opportunities
            {filtersActive && <span className="text-[10px] font-normal text-ink-3">filtered</span>}
          </span>
        }
        action={
          <div className="flex items-center gap-1.5">
            {filtersActive && (
              <button
                type="button"
                onClick={() => {
                  setSearch('')
                  setStage('All')
                  setStatus('All')
                }}
                className="text-[11px] text-ink-3 transition-colors hover:text-ink"
              >
                Clear
              </button>
            )}
          </div>
        }
      >
        {/* toolbar */}
        <div className="flex flex-col gap-2.5 border-b border-line px-3 py-2.5 lg:flex-row lg:items-center">
          <div className="relative w-full lg:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search company, owner or industry"
              aria-label="Search deals list"
              className="h-8 w-full rounded-md border border-line bg-[#0a0c0e] pr-7 pl-8 text-[12px] text-ink placeholder:text-ink-3 hover:border-line-2 focus:border-[#3b3a7a] focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute top-1/2 right-2 -translate-y-1/2 text-ink-3 hover:text-ink"
                aria-label="Clear search"
              >
                <X className="size-3" />
              </button>
            )}
          </div>

          <div className="flex flex-1 flex-wrap items-center gap-1">
            {FILTER_STAGES.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStage(s)}
                className={cx(
                  'h-7 rounded-md border px-2 text-[11px] font-medium transition-colors',
                  stage === s
                    ? 'border-[#34317a] bg-[#1b1a33] text-brand-2'
                    : 'border-transparent text-ink-3 hover:bg-[#14171b] hover:text-ink-2',
                )}
              >
                {s}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <SlidersHorizontal className="size-3.5 text-ink-3" />
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              aria-label="Filter by status"
              className="h-7 rounded-md border border-line bg-[#0a0c0e] px-1.5 text-[11px] text-ink-2 focus:border-[#3b3a7a] focus:outline-none"
            >
              <option value="All">All statuses</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        {failed ? (
          <ErrorState
            title="Could not load deals"
            message={error?.message || 'The backend did not return a deal list.'}
            onRetry={reload}
          />
        ) : loading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-11" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Building2}
            title={filtersActive ? 'No deals match these filters' : 'No deals yet'}
            description={
              filtersActive
                ? 'Try a different search term or clear the stage and status filters.'
                : 'Create your first deal and DealMind will start building a memory for it.'
            }
            action={
              filtersActive ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setSearch('')
                    setStage('All')
                    setStatus('All')
                  }}
                >
                  Clear filters
                </button>
              ) : (
                <button type="button" className="btn btn-primary" onClick={() => setShowCreate(true)}>
                  <Plus className="size-3.5" />
                  New deal
                </button>
              )
            }
          />
        ) : (
          <>
            {/* desktop table */}
            <div className="hidden md:block">
              <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.1fr)_36px] items-center gap-3 border-b border-line px-4 py-2">
                <SortHeader label="Company" active={sort.key === 'company'} dir={sort.dir} onClick={() => toggleSort('company')} />
                <SortHeader label="Value" active={sort.key === 'value'} dir={sort.dir} onClick={() => toggleSort('value')} />
                <span className="eyebrow">Stage</span>
                <span className="eyebrow">Status</span>
                <SortHeader label="Last interaction" active={sort.key === 'recent'} dir={sort.dir} onClick={() => toggleSort('recent')} />
                <span />
              </div>
              <ul>
                {filtered.map((deal) => (
                  <li key={deal.id} className="border-b border-line/70 last:border-b-0">
                    <Link
                      to={path(`/deals/${deal.id}`)}
                      className="row-hover group grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.1fr)_36px] items-center gap-3 px-4 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-[6px] border border-line bg-[#15181c] text-[9.5px] font-semibold text-ink-2">
                          {deal.company.slice(0, 2).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-[12.5px] font-medium text-ink">{deal.company}</p>
                          <p className="truncate text-[10.5px] text-ink-3">
                            {deal.owner}
                            {deal.industry && deal.industry !== '—' ? ` · ${deal.industry}` : ''}
                          </p>
                        </div>
                      </div>
                      <p className="num truncate text-[12px] text-ink-2">{formatCurrency(deal.value)}</p>
                      <div>
                        <Badge tone={stageTone(deal.stage)}>{deal.stage}</Badge>
                      </div>
                      <div>
                        <Badge tone={statusTone(deal.status)} dot>
                          {deal.status}
                        </Badge>
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-[11.5px] text-ink-2">{formatRelative(deal.lastInteractionAt)}</p>
                        <p className="text-[10px] text-ink-3">
                          {deal.interactionCount ? `${deal.interactionCount} interactions` : 'No interactions'}
                        </p>
                      </div>
                      <ChevronRight className="size-4 justify-self-end text-ink-3 transition-transform group-hover:translate-x-0.5 group-hover:text-ink-2" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            {/* mobile cards */}
            <ul className="divide-y divide-line md:hidden">
              {filtered.map((deal) => (
                <li key={deal.id}>
                  <Link to={path(`/deals/${deal.id}`)} className="row-hover block px-4 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-[6px] border border-line bg-[#15181c] text-[9.5px] font-semibold text-ink-2">
                          {deal.company.slice(0, 2).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-ink">{deal.company}</p>
                          <p className="truncate text-[10.5px] text-ink-3">{deal.owner}</p>
                        </div>
                      </div>
                      <p className="num shrink-0 text-[12px] text-ink-2">{formatCompact(deal.value)}</p>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Badge tone={stageTone(deal.stage)}>{deal.stage}</Badge>
                      <Badge tone={statusTone(deal.status)} dot>
                        {deal.status}
                      </Badge>
                      <span className="ml-auto text-[10px] text-ink-3">{formatRelative(deal.lastInteractionAt)}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </SectionCard>

      <p className="flex items-center gap-1.5 px-1 text-[10.5px] text-ink-3">
        <Users className="size-3" />
        Deal ownership, stage and status are stored per deal. Interactions and AI evidence live on the deal page.
      </p>

      <Modal
        open={showCreate}
        onClose={closeCreate}
        title="Create deal"
        description={isDemo ? "Add a sample opportunity in this browser." : "Add an opportunity to your workspace."}
      >
        <CreateDealForm onClose={closeCreate} />
      </Modal>
    </div>
  )
}
