import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, FileText, X } from 'lucide-react'
import { cx, formatDate, formatDateShort, formatTime, interactionLabel } from '../lib/format'
import { Badge } from './primitives'

const InteractionViewerContext = createContext(null)

/**
 * Splits `content` around the first match of `quote`.
 * Tries exact match, trimmed exact match, then case-insensitive exact substring match
 * (preserving original casing from `content`).
 */
export function splitAroundQuote(content, quote) {
  const text = String(content ?? '')
  const raw = String(quote ?? '').trim()
  if (!text || !raw) return { before: text, match: '', after: '', found: false }

  let idx = text.indexOf(quote)
  let length = String(quote ?? '').length

  if (idx === -1) {
    idx = text.indexOf(raw)
    length = raw.length
  }

  if (idx === -1) {
    const lowerText = text.toLowerCase()
    const lowerRaw = raw.toLowerCase()
    idx = lowerText.indexOf(lowerRaw)
    length = raw.length
  }

  if (idx === -1) return { before: text, match: '', after: '', found: false }

  return {
    before: text.slice(0, idx),
    match: text.slice(idx, idx + length),
    after: text.slice(idx + length),
    found: true,
  }
}

const LONG_VIEWER_CHARS = 4000
const VIEWER_CONTEXT_CHARS = 1500

function SourceInteractionDialog({ state, onClose }) {
  const markRef = useRef(null)
  const [expandedKey, setExpandedKey] = useState(null)
  const interaction = state?.interaction ?? null
  const quote = state?.quote ?? ''
  const showFull = expandedKey === state?.key

  useEffect(() => {
    if (!state) return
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
  }, [state, onClose])

  useEffect(() => {
    if (!state) return
    const node = markRef.current
    if (node && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [state])

  if (!state || !interaction) return null

  const fullContent = interaction.content || ''
  const isLong = fullContent.length > LONG_VIEWER_CHARS
  const parts = splitAroundQuote(fullContent, quote)
  const windowBefore =
    !showFull && isLong && parts.found && parts.before.length > VIEWER_CONTEXT_CHARS
      ? `…${parts.before.slice(-VIEWER_CONTEXT_CHARS)}`
      : parts.before
  const windowAfter =
    !showFull && isLong && parts.found && parts.after.length > VIEWER_CONTEXT_CHARS
      ? `${parts.after.slice(0, VIEWER_CONTEXT_CHARS)}…`
      : parts.after
  const plainDisplay =
    !showFull && isLong ? `${fullContent.slice(0, VIEWER_CONTEXT_CHARS).trimEnd()}…` : fullContent

  return (
    <div
      className="fixed inset-0 z-[75] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Source interaction"
    >
      <div
        className="fixed inset-0 backdrop-blur-[2px]"
        style={{ backgroundColor: 'var(--dm-scrim)' }}
        onClick={onClose}
      />
      <aside className="relative z-10 flex h-dvh w-full flex-col border-l border-line-2 bg-panel shadow-2xl sm:max-w-[540px]">
        <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="neutral">{interactionLabel(interaction.type || 'note')}</Badge>
              {interaction.id && (
                <span className="font-mono text-[11.5px] text-ink-3">{interaction.id}</span>
              )}
            </div>
            <h2
              className="mt-2 font-display text-[17px] leading-snug font-semibold tracking-[-0.015em] text-ink"
            >
              {interaction.title || interactionLabel(interaction.type || 'note')}
            </h2>
            <p className="mt-1 text-[12.5px] text-ink-3">
              {formatDate(interaction.date)}
              {formatTime(interaction.date) ? ` · ${formatTime(interaction.date)}` : ''}
              {interaction.duration ? ` · ${interaction.duration} min` : ''}
              {interaction.author ? ` · ${interaction.author}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="-mr-1 shrink-0 rounded-lg p-2 text-ink-3 transition-colors hover:bg-hover hover:text-ink"
            aria-label="Close source interaction"
          >
            <X className="size-4.5" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          {quote && !parts.found && (
            <div className="mb-4 rounded-lg border border-mark-border bg-inset px-3.5 py-3">
              <p className="eyebrow mb-1.5">Referenced quote</p>
              <p className="font-serif text-[15px] leading-relaxed italic">
                <mark className="quote-mark bg-mark text-mark-ink">{quote}</mark>
              </p>
            </div>
          )}

          <p className="text-[14.5px] leading-[1.75] whitespace-pre-line text-ink">
            {parts.found ? (
              <>
                {windowBefore}
                <mark
                  ref={markRef}
                  data-highlighted="true"
                  className="quote-mark bg-mark font-serif text-[15.5px] text-mark-ink"
                >
                  {parts.match}
                </mark>
                {windowAfter}
              </>
            ) : (
              plainDisplay
            )}
          </p>
          {isLong && (
            <button
              type="button"
              onClick={() => setExpandedKey((prev) => (prev === state?.key ? null : state?.key))}
              className="mt-3 text-[12.5px] font-medium text-brand-2 hover:underline"
            >
              {showFull ? 'Collapse transcript' : 'Show full transcript'}
            </button>
          )}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-line bg-inset px-4 py-3 sm:px-6">
          <p className="text-[12px] text-ink-3">
            {parts.found ? 'Exact quoted passage highlighted' : 'Full original interaction'}
          </p>
          <button type="button" onClick={onClose} className="btn btn-soft h-9 px-3.5 text-[13px]">
            Done
          </button>
        </footer>
      </aside>
    </div>
  )
}

export function InteractionViewerProvider({ children }) {
  const [viewer, setViewer] = useState(null)

  const openInteraction = useCallback(({ interaction, quote = '' }) => {
    if (!interaction) return
    setViewer({ interaction, quote, key: Date.now() })
  }, [])

  const closeInteraction = useCallback(() => {
    setViewer(null)
  }, [])

  const value = useMemo(
    () => ({ openInteraction, closeInteraction }),
    [openInteraction, closeInteraction],
  )

  return (
    <InteractionViewerContext.Provider value={value}>
      {children}
      <SourceInteractionDialog state={viewer} onClose={closeInteraction} />
    </InteractionViewerContext.Provider>
  )
}

export function useInteractionViewer() {
  return useContext(InteractionViewerContext)
}

/**
 * Shared clickable Customer Quote rendered in Newsreader serif with highlighter
 * styling, source Interaction type, and date. Clicking opens the full original
 * Interaction with the exact quoted substring persistently highlighted.
 */
export function Quote({
  quote,
  interactionId,
  interaction,
  contactName,
  type,
  date,
  onClick,
  className = '',
}) {
  const viewer = useInteractionViewer()
  const text = String(quote ?? '').trim()
  if (!text) return null

  const resolvedType = interaction?.type || type || 'note'
  const resolvedDate = interaction?.date || date || null
  const speaker = String(contactName ?? '').trim()
  const metaParts = []
  if (speaker) metaParts.push(speaker)
  metaParts.push(interactionLabel(resolvedType))
  if (resolvedDate) metaParts.push(formatDateShort(resolvedDate))
  const metaLabel = metaParts.filter(Boolean).join(' · ')
  const clickable = Boolean(interaction || onClick)

  const handleClick = (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (interaction && viewer?.openInteraction) {
      viewer.openInteraction({ interaction, quote: text })
      return
    }
    onClick?.(interactionId, text, interaction)
  }

  const inner = (
    <>
      <span className="block text-[15px] leading-[1.6] font-normal">
        <span className="quote-mark bg-mark font-serif text-mark-ink italic">
          “{text}”
        </span>
      </span>
      <span className="mt-1.5 flex items-center gap-1.5 font-mono text-[11.5px] text-ink-3">
        <FileText className="size-3 shrink-0" aria-hidden="true" />
        <span>{metaLabel}</span>
        {clickable && (
          <span className="ml-auto inline-flex items-center gap-0.5 font-sans text-[11.5px] font-medium text-ink-3 transition-colors group-hover:text-ink">
            Source
            <ArrowUpRight className="size-3" aria-hidden="true" />
          </span>
        )}
      </span>
    </>
  )

  if (!clickable) {
    return <blockquote className={cx('block text-left', className)}>{inner}</blockquote>
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      className={cx(
        'group block w-full rounded-lg border border-transparent px-1.5 py-1 text-left transition-colors hover:border-line hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
        className,
      )}
    >
      {inner}
    </button>
  )
}
