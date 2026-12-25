import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowUpRight, Briefcase, FileText, MessageSquare, X } from 'lucide-react'
import { useConnection } from '../lib/useConnection'
import { cx, formatCompact, statusTone } from '../lib/format'
import { Badge, EmptyState, ErrorState, Skeleton } from './primitives'
import AskPanel from './AskPanel'
import BriefingPanel from './Briefing'

function pickDefaultDeal(deals = [], preferredId = null) {
  if (preferredId && deals.some((d) => d.id === preferredId)) return preferredId
  const atRisk = deals.find((d) => d.status === 'At Risk')
  if (atRisk) return atRisk.id
  return deals[0]?.id ?? ''
}

export default function AgentDrawer({ open, request, routeDealId, onClose }) {
  const { path, api: { getDeals, getDeal, getBrief, generateBriefing } } = useConnection()
  const navigate = useNavigate()

  const [dealsState, setDealsState] = useState({ status: 'idle', data: [], error: null })
  const [selectedId, setSelectedId] = useState('')
  const [tab, setTab] = useState('ask')
  const [detailState, setDetailState] = useState({ status: 'idle', data: null, error: null })
  const [briefState, setBriefState] = useState({ status: 'idle', data: null, error: null })
  const [pendingQuestion, setPendingQuestion] = useState(null)

  // Close on Escape and lock body scroll while open.
  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.()
    }
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  // Load deal list freshly whenever the drawer opens.
  useEffect(() => {
    if (!open) return
    let active = true
    setDealsState((s) => ({ ...s, status: s.data.length ? 'success' : 'loading', error: null }))
    getDeals()
      .then((list) => {
        if (!active) return
        setDealsState({ status: 'success', data: list, error: null })
        setSelectedId((prev) => {
          if (request?.dealId && list.some((d) => d.id === request.dealId)) return request.dealId
          if (routeDealId && list.some((d) => d.id === routeDealId)) return routeDealId
          if (prev && list.some((d) => d.id === prev)) return prev
          return pickDefaultDeal(list)
        })
      })
      .catch((error) => {
        if (!active) return
        setDealsState({ status: 'error', data: [], error })
      })
    return () => {
      active = false
    }
  }, [open, request?.key, request?.dealId, routeDealId, getDeals])

  // Apply explicit tab / deal / question requests when triggered.
  useEffect(() => {
    if (!open || !request) return
    if (request.tab === 'briefing' || request.tab === 'ask') {
      setTab(request.tab)
    }
    if (request.dealId) {
      setSelectedId(request.dealId)
    } else if (routeDealId) {
      setSelectedId(routeDealId)
    }
    if (request.question) {
      setPendingQuestion({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text: request.question })
    }
  }, [open, request, routeDealId])

  // Load the selected deal's details (interactions, concerns, objections).
  useEffect(() => {
    if (!open || !selectedId) return
    let active = true
    setDetailState({ status: 'loading', data: null, error: null })
    getDeal(selectedId)
      .then((data) => {
        if (!active) return
        setDetailState({ status: 'success', data, error: null })
      })
      .catch((error) => {
        if (!active) return
        setDetailState({ status: 'error', data: null, error })
      })
    return () => {
      active = false
    }
  }, [open, selectedId, getDeal])

  // Load the saved Brief from the shared backend endpoint whenever the drawer or deal changes.
  useEffect(() => {
    if (!open || !selectedId) return
    let active = true
    setBriefState({ status: 'loading', data: null, error: null })
    getBrief(selectedId)
      .then((data) => {
        if (!active) return
        setBriefState({ status: 'success', data, error: null })
      })
      .catch((error) => {
        if (!active) return
        setBriefState({ status: 'error', data: null, error })
      })
    return () => {
      active = false
    }
  }, [open, selectedId, getBrief])

  useEffect(() => {
    if (!open || !selectedId) return
    const onBriefUpdated = (event) => {
      if (event.detail?.dealId === selectedId && event.detail?.brief) {
        setBriefState({ status: 'success', data: event.detail.brief, error: null })
      }
    }
    window.addEventListener('dealmind:brief-updated', onBriefUpdated)
    return () => window.removeEventListener('dealmind:brief-updated', onBriefUpdated)
  }, [open, selectedId])

  const selectedDeal = detailState.data

  const handleGenerateBriefing = useCallback(async () => {
    if (!selectedId) return
    setBriefState((prev) => ({ status: 'loading', data: prev.data, error: null }))
    try {
      const data = await generateBriefing(selectedId)
      setBriefState({ status: 'success', data, error: null })
      window.dispatchEvent(new CustomEvent('dealmind:brief-updated', { detail: { dealId: selectedId, brief: data } }))
    } catch (error) {
      setBriefState((prev) => ({ status: prev.data ? 'success' : 'error', data: prev.data, error }))
    }
  }, [selectedId, generateBriefing])

  const handleCite = useCallback(
    (interactionId) => {
      if (!selectedId || !interactionId) return
      onClose?.()
      navigate(path(`/deals/${selectedId}`), { state: { citeId: interactionId, citeKey: Date.now() } })
    },
    [selectedId, navigate, path, onClose],
  )

  const handleAskFromBriefing = useCallback((text) => {
    if (!text) return
    setTab('ask')
    setPendingQuestion({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text })
  }, [])

  const dealSummary = useMemo(
    () => dealsState.data.find((d) => d.id === selectedId) ?? null,
    [dealsState.data, selectedId],
  )

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[65] flex justify-end" role="dialog" aria-modal="true" aria-label="Ask DealMind">
      <div
        className="fixed inset-0 backdrop-blur-[2px]"
        style={{ backgroundColor: 'var(--dm-scrim)' }}
        onClick={onClose}
      />
      <aside className="relative z-10 flex h-dvh w-full max-w-[560px] flex-col border-l border-line-2 bg-panel shadow-2xl">
        {/* drawer header */}
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg border border-brand-border bg-brand-soft">
              <MessageSquare className="size-4 text-brand-2" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                Ask DealMind
              </h2>
              <p className="text-[12px] text-ink-3">Deal-scoped Q&amp;A and Briefs</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <kbd className="hidden rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-[11px] text-ink-3 sm:inline">
              Esc
            </kbd>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-ink-3 transition-colors hover:bg-hover hover:text-ink"
              aria-label="Close Ask DealMind"
            >
              <X className="size-4.5" />
            </button>
          </div>
        </div>

        {/* deal picker + mode tabs */}
        <div className="space-y-3 border-b border-line bg-inset px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            <label htmlFor="agent-deal-picker" className="sr-only">
              Select deal
            </label>
            <select
              id="agent-deal-picker"
              value={selectedId}
              onChange={(e) => {
                setSelectedId(e.target.value)
                setPendingQuestion(null)
              }}
              disabled={dealsState.status === 'loading' || dealsState.data.length === 0}
              className="h-9 min-w-0 flex-1 rounded-lg border border-line-2 bg-panel px-3 text-[13.5px] font-medium text-ink focus:border-brand focus:outline-none disabled:opacity-60"
            >
              {dealsState.data.length === 0 ? (
                <option value="">{dealsState.status === 'loading' ? 'Loading deals…' : 'No deals available'}</option>
              ) : (
                dealsState.data.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.company} · {d.stage} · {formatCompact(d.value, d.currency)}
                  </option>
                ))
              )}
            </select>
            {selectedId && (
              <Link
                to={path(`/deals/${selectedId}`)}
                onClick={onClose}
                className="btn btn-ghost h-9 shrink-0 px-2.5 text-[12.5px]"
                title="Open full deal page"
              >
                Open
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            )}
          </div>

          {dealSummary && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="grid flex-1 grid-cols-2 rounded-lg border border-line bg-panel p-0.5" role="tablist" aria-label="DealMind mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'ask'}
                  onClick={() => setTab('ask')}
                  className={cx(
                    'flex h-8 items-center justify-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors',
                    tab === 'ask'
                      ? 'bg-brand-soft text-ink shadow-[inset_0_0_0_1px_var(--dm-brand-border)]'
                      : 'text-ink-3 hover:text-ink',
                  )}
                >
                  <MessageSquare className="size-3.5" aria-hidden="true" />
                  Ask
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'briefing'}
                  onClick={() => setTab('briefing')}
                  className={cx(
                    'flex h-8 items-center justify-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors',
                    tab === 'briefing'
                      ? 'bg-brand-soft text-ink shadow-[inset_0_0_0_1px_var(--dm-brand-border)]'
                      : 'text-ink-3 hover:text-ink',
                  )}
                >
                  <FileText className="size-3.5" aria-hidden="true" />
                  Brief
                </button>
              </div>
              <Badge tone={statusTone(dealSummary.status)} dot>
                {dealSummary.status}
              </Badge>
            </div>
          )}
        </div>

        {/* drawer body */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {dealsState.status === 'error' ? (
            <ErrorState
              title="Could not load deals"
              message={dealsState.error?.message || 'Unable to fetch your pipeline.'}
              onRetry={() => {
                setDealsState((s) => ({ ...s, status: 'loading', error: null }))
                getDeals()
                  .then((list) => {
                    setDealsState({ status: 'success', data: list, error: null })
                    setSelectedId((prev) => prev || pickDefaultDeal(list, routeDealId))
                  })
                  .catch((error) => setDealsState({ status: 'error', data: [], error }))
              }}
            />
          ) : dealsState.status === 'success' && dealsState.data.length === 0 ? (
            <EmptyState
              icon={Briefcase}
              title="No deals yet"
              description="Create a deal and log an interaction first so DealMind has recorded evidence to cite."
              action={
                <Link to={path('/deals?new=1')} onClick={onClose} className="btn btn-primary">
                  Create deal
                </Link>
              }
            />
          ) : detailState.status === 'error' ? (
            <ErrorState
              title="Could not load this deal"
              message={detailState.error?.message || 'Try selecting another deal.'}
              onRetry={() => {
                setDetailState({ status: 'loading', data: null, error: null })
                getDeal(selectedId)
                  .then((data) => setDetailState({ status: 'success', data, error: null }))
                  .catch((error) => setDetailState({ status: 'error', data: null, error }))
              }}
            />
          ) : !selectedDeal ? (
            <div className="space-y-3 p-5">
              <Skeleton className="h-12 w-3/4" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-16 w-5/6" />
            </div>
          ) : tab === 'briefing' ? (
            <div className="flex-1 overflow-y-auto">
              <BriefingPanel
                embedded
                deal={selectedDeal}
                interactions={selectedDeal.interactions ?? []}
                briefing={briefState.data}
                status={briefState.status}
                error={briefState.error}
                onGenerate={handleGenerateBriefing}
                onAsk={handleAskFromBriefing}
                onCite={handleCite}
              />
            </div>
          ) : (
            <AskPanel
              key={selectedDeal.id}
              embedded
              dealId={selectedDeal.id}
              company={selectedDeal.company}
              interactions={selectedDeal.interactions ?? []}
              interactionCount={selectedDeal.interactions?.length ?? 0}
              suggestedQuestions={briefState.data?.suggestedQuestions ?? []}
              question={pendingQuestion}
              onQuestionHandled={() => setPendingQuestion(null)}
              onCite={handleCite}
            />
          )}
        </div>
      </aside>
    </div>
  )
}
