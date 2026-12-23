import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCheck,
  Clock3,
  CloudOff,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Upload,
  Users,
} from 'lucide-react'
import { useConnection } from '../lib/useConnection'
import { cx, formatDate, formatTime, interactionLabel } from '../lib/format'
import { Badge, EmptyState, Spinner, useToast } from './primitives'

const TYPES = [
  { value: 'note', label: 'Note', icon: MessageSquare },
  { value: 'call', label: 'Call', icon: Phone },
  { value: 'email', label: 'Email', icon: Mail },
  { value: 'meeting', label: 'Meeting', icon: Users },
]

const TYPE_META = {
  call: { icon: Phone, color: 'text-brand-2' },
  meeting: { icon: Users, color: 'text-brand-2' },
  email: { icon: Mail, color: 'text-warn-ink' },
  note: { icon: MessageSquare, color: 'text-ink-2' },
}

const MEMORY = {
  synced: { label: 'Memory synced', tone: 'good', icon: CheckCheck },
  pending: { label: 'Sync pending', tone: 'warn', icon: Clock3 },
  failed: { label: 'Sync failed', tone: 'bad', icon: AlertTriangle },
  not_configured: { label: 'Not configured', tone: 'neutral', icon: CloudOff },
}

function MemoryStatus({ status }) {
  const meta = MEMORY[status] ?? MEMORY.not_configured
  const Icon = meta.icon
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 text-[12px] font-medium',
        meta.tone === 'good' && 'text-good-ink',
        meta.tone === 'warn' && 'text-warn-ink',
        meta.tone === 'bad' && 'text-bad-ink',
        meta.tone === 'neutral' && 'text-ink-3',
      )}
    >
      <Icon className="size-3.5" />
      {meta.label}
    </span>
  )
}

const MAX_TRANSCRIPT_BYTES = 256 * 1024
const LONG_INTERACTION_CHARS = 1500
const PREVIEW_CHARS = 320

function formatByteSize(text) {
  const kb = Math.max(1, Math.round(new TextEncoder().encode(text).length / 1024))
  return `${kb} KB`
}

function InteractionBody({ content }) {
  const [expanded, setExpanded] = useState(false)
  const isLong = (content?.length ?? 0) > LONG_INTERACTION_CHARS

  if (!isLong) {
    return (
      <p className="mt-2.5 text-[13.5px] leading-[1.65] whitespace-pre-line text-ink-2">
        {content}
      </p>
    )
  }

  return (
    <div className="mt-2.5">
      {expanded ? (
        <div className="max-h-[420px] overflow-y-auto rounded-lg border border-line bg-panel/60 px-3 py-2.5">
          <p className="text-[13.5px] leading-[1.65] whitespace-pre-line text-ink-2">{content}</p>
        </div>
      ) : (
        <p className="text-[13.5px] leading-[1.65] whitespace-pre-line text-ink-2">
          {content.slice(0, PREVIEW_CHARS).trimEnd()}…
        </p>
      )}
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="mt-2 text-[12.5px] font-medium text-brand-2 hover:underline"
      >
        {expanded
          ? 'Collapse transcript'
          : `Show full transcript (${formatByteSize(content)})`}
      </button>
    </div>
  )
}

function Composer({ dealId, onSaved }) {
  const { api: { addInteraction, uploadTranscript } } = useConnection()
  const [type, setType] = useState('note')
  const [content, setContent] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const fileInputRef = useRef(null)
  const { push } = useToast()

  const handleTranscriptFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > MAX_TRANSCRIPT_BYTES) {
      setError('Transcript exceeds maximum size of 256 KB.')
      return
    }
    const lower = file.name.toLowerCase()
    if (!['.txt', '.md', '.vtt', '.srt'].some((ext) => lower.endsWith(ext))) {
      setError('Unsupported file format. Upload .txt, .md, .vtt, or .srt.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const targetType = type === 'meeting' ? 'meeting' : 'call'
      const saved = await uploadTranscript(dealId, { file, type: targetType })
      push({
        title: 'Transcript uploaded',
        description: `${file.name} parsed with speaker labels preserved.`,
        tone: 'success',
      })
      onSaved?.(saved)
    } catch (err) {
      setError(err.message || 'Could not upload transcript.')
    } finally {
      setSaving(false)
    }
  }

  const submit = async (e) => {
    e.preventDefault()
    const text = content.trim()
    if (text.length < 4) {
      setError('Write at least a few words about the interaction.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const firstLine = text.split(/[.\n]/)[0].trim()
      const title = firstLine.length > 64 ? `${firstLine.slice(0, 61).trim()}…` : firstLine
      const saved = await addInteraction(dealId, { type, title, content: text })
      setContent('')
      push({
        title: 'Interaction saved',
        description: `${interactionLabel(type)} added to the timeline and queued for Memory Sync.`,
        tone: 'success',
      })
      onSaved?.(saved)
    } catch (err) {
      setError(err.message || 'Could not save the interaction. Please retry.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="border-b border-line bg-inset px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        {TYPES.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            onClick={() => setType(value)}
            aria-pressed={type === value}
            className={cx(
              'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] font-medium transition-colors',
              type === value
                ? 'border-brand-border bg-brand-soft text-brand-2'
                : 'border-line bg-panel text-ink-3 hover:border-line-2 hover:text-ink',
            )}
          >
            <Icon className="size-3.5" />
            {label}
          </button>
        ))}
        <span className="ml-auto flex items-center gap-2 text-[12px] text-ink-3">
          {uploadTranscript && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.md,.vtt,.srt"
                aria-label="Upload transcript file"
                className="sr-only"
                onChange={handleTranscriptFile}
              />
              <button
                type="button"
                disabled={saving}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 text-[12.5px] font-medium text-ink-2 transition-colors hover:border-line-2 hover:text-ink"
              >
                <Upload className="size-3.5" aria-hidden="true" />
                Upload transcript
              </button>
            </>
          )}
          <span className="hidden sm:inline">Queued for Memory Sync on save</span>
        </span>
      </div>

      <div className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:items-end">
        <textarea
          value={content}
          onChange={(e) => {
            setContent(e.target.value)
            if (error) setError(null)
          }}
          rows={2}
          placeholder="What did the customer say? e.g. Legal needs the pen-test summary before review."
          aria-label="New interaction note"
          className="field min-h-[64px] flex-1 resize-y"
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submit(e)
          }}
        />
        <button type="submit" disabled={saving || !content.trim()} className="btn btn-primary h-10 shrink-0">
          {saving ? <Spinner className="size-4" /> : <Plus className="size-4" />}
          {saving ? 'Saving…' : 'Log interaction'}
        </button>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        {error ? (
          <p className="text-[12.5px] text-bad-ink">{error}</p>
        ) : (
          <p className="text-[12px] text-ink-3">Saved to the timeline and immediately citable.</p>
        )}
        <span className="hidden font-mono text-[11.5px] text-ink-3 sm:block">⌘↵</span>
      </div>
    </form>
  )
}

export default function Timeline({
  dealId,
  interactions = [],
  highlightId,
  highlightKey,
  onSaved,
  onDismissHighlight,
}) {
  const [dismissedKey, setDismissedKey] = useState(null)
  const itemRefs = useRef(new Map())
  const activeHighlight =
    highlightId && dismissedKey !== (highlightKey ?? highlightId) ? highlightId : null

  useEffect(() => {
    if (!highlightId) return
    const node = itemRefs.current.get(highlightId)
    if (!node) return
    node.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [highlightId, highlightKey])

  const dismissHighlight = () => {
    setDismissedKey(highlightKey ?? highlightId)
    onDismissHighlight?.()
  }

  const sorted = [...interactions].sort((a, b) => new Date(b.date) - new Date(a.date))
  const synced = sorted.filter((i) => i.memoryStatus === 'synced').length
  const notConfigured = sorted.filter((i) => i.memoryStatus === 'not_configured').length
  const externalTotal = sorted.length - notConfigured

  return (
    <section className="card overflow-hidden" aria-label="Interaction timeline">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <h2 className="font-display text-[15px] font-semibold text-ink">Interaction timeline</h2>
          <span className="num rounded-md border border-line bg-raised px-2 py-0.5 text-[11.5px] text-ink-3">
            {sorted.length}
          </span>
        </div>
        <span className="text-[12.5px] text-ink-3">
          {!sorted.length
            ? 'Nothing captured yet'
            : externalTotal === 0
              ? 'External memory not configured'
              : `${synced} of ${externalTotal} synced`}
        </span>
      </header>

      <Composer dealId={dealId} onSaved={onSaved} />

      {sorted.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No interactions yet"
          description="Log the first call, email, meeting, or note above so DealMind can build briefings and cite evidence."
        />
      ) : (
        <ol className="relative px-5 py-5">
          <span className="absolute top-7 bottom-7 left-[35px] w-px bg-line" aria-hidden="true" />
          {sorted.map((item) => {
            const meta = TYPE_META[item.type] ?? TYPE_META.note
            const Icon = meta.icon
            const isFlash = activeHighlight === item.id
            return (
              <li
                key={item.id}
                ref={(node) => {
                  if (node) itemRefs.current.set(item.id, node)
                  else itemRefs.current.delete(item.id)
                }}
                className="relative pb-5 pl-12 last:pb-0"
              >
                <span
                  className={cx(
                    'absolute top-0 left-0 z-10 flex size-8 items-center justify-center rounded-full border bg-panel transition-colors duration-300',
                    isFlash ? 'border-brand ring-4 ring-brand/20' : 'border-line-2',
                  )}
                >
                  <Icon className={cx('size-4', meta.color)} />
                </span>

                <article
                  className={cx(
                    'rounded-xl border px-4 py-3.5 transition-colors duration-500',
                    isFlash ? 'border-brand-border bg-brand-soft' : 'border-line bg-inset hover:border-line-2',
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="neutral">{interactionLabel(item.type)}</Badge>
                        <h3 className="text-[14px] font-semibold text-ink">{item.title || interactionLabel(item.type)}</h3>
                      </div>
                      <p className="mt-1 text-[12px] text-ink-3">
                        {formatDate(item.date)} · {formatTime(item.date)}
                        {item.duration ? ` · ${item.duration} min` : ''}
                        {item.author ? ` · ${item.author}` : ''}
                      </p>
                    </div>
                    <span className="font-mono text-[11.5px] text-ink-3">{item.id}</span>
                  </div>

                  {isFlash && (
                    <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-mark-border bg-panel px-3 py-1.5">
                      <span className="text-[12px] font-medium text-ink">Cited interaction</span>
                      <button
                        type="button"
                        onClick={dismissHighlight}
                        className="text-[12px] font-medium text-brand-2 hover:underline"
                      >
                        Dismiss highlight
                      </button>
                    </div>
                  )}

                  <InteractionBody content={item.content} />

                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line/75 pt-2.5">
                    <MemoryStatus status={item.memoryStatus} />
                    {(item.tags ?? []).map((tag) => (
                      <span key={tag} className="text-[12px] text-ink-3">
                        #{tag}
                      </span>
                    ))}
                  </div>
                </article>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
