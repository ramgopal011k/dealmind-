import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCheck,
  Clock3,
  Mail,
  MessageSquare,
  Phone,
  Plus,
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
  call: { icon: Phone, color: 'text-[#8fb8ff]' },
  meeting: { icon: Users, color: 'text-[#b9b6ff]' },
  email: { icon: Mail, color: 'text-[#f7c46c]' },
  note: { icon: MessageSquare, color: 'text-ink-2' },
}

const MEMORY = {
  synced: { label: 'Memory synced', tone: 'good', icon: CheckCheck },
  pending: { label: 'Sync pending', tone: 'warn', icon: Clock3 },
  failed: { label: 'Sync failed', tone: 'bad', icon: AlertTriangle },
}

function MemoryStatus({ status }) {
  const meta = MEMORY[status] ?? MEMORY.synced
  const Icon = meta.icon
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 text-[10px]',
        meta.tone === 'good' && 'text-[#6ee7b7]',
        meta.tone === 'warn' && 'text-[#f7c46c]',
        meta.tone === 'bad' && 'text-[#fb9aa6]',
        !MEMORY[status] && 'text-ink-3',
      )}
    >
      <Icon className="size-3" />
      {meta.label}
    </span>
  )
}

function Composer({ dealId, onSaved }) {
  const { api: { addInteraction } } = useConnection()
  const [type, setType] = useState('note')
  const [content, setContent] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const { push } = useToast()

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
        description: `${interactionLabel(type)} added to the timeline and queued for memory sync.`,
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
    <form onSubmit={submit} className="border-b border-line bg-[#0d0f12] px-4 py-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {TYPES.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            onClick={() => setType(value)}
            aria-pressed={type === value}
            className={cx(
              'inline-flex h-6.5 items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium transition-colors',
              type === value
                ? 'border-[#34317a] bg-[#1b1a33] text-brand-2'
                : 'border-line bg-[#111418] text-ink-3 hover:text-ink-2',
            )}
          >
            <Icon className="size-3" />
            {label}
          </button>
        ))}
        <span className="ml-auto text-[10px] text-ink-3">Added to memory on save</span>
      </div>

      <div className="mt-2 flex items-end gap-2">
        <textarea
          value={content}
          onChange={(e) => {
            setContent(e.target.value)
            if (error) setError(null)
          }}
          rows={2}
          placeholder="What did the customer say? e.g. Legal needs the pen-test summary before review."
          aria-label="New interaction note"
          className="field min-h-[54px] flex-1 resize-y leading-relaxed"
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submit(e)
          }}
        />
        <button type="submit" disabled={saving || !content.trim()} className="btn btn-primary h-8.5 shrink-0">
          {saving ? <Spinner className="size-3.5" /> : <Plus className="size-3.5" />}
          {saving ? 'Saving…' : 'Log interaction'}
        </button>
      </div>
      <div className="mt-1 flex items-center justify-between gap-2">
        {error ? (
          <p className="text-[11px] text-[#fb9aa6]">{error}</p>
        ) : (
          <p className="text-[10.5px] text-ink-3">Saved to the backend, then reloaded from the timeline.</p>
        )}
        <span className="hidden font-mono text-[10px] text-ink-3 sm:block">⌘↵</span>
      </div>
    </form>
  )
}

export default function Timeline({ dealId, interactions = [], highlightId, highlightKey, onSaved }) {
  const [flash, setFlash] = useState(null)
  const itemRefs = useRef(new Map())

  useEffect(() => {
    if (!highlightId) return
    const node = itemRefs.current.get(highlightId)
    if (!node) return
    node.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setFlash(highlightId)
    const t = setTimeout(() => setFlash(null), 1800)
    return () => clearTimeout(t)
  }, [highlightId, highlightKey])

  const sorted = [...interactions].sort((a, b) => new Date(b.date) - new Date(a.date))
  const synced = sorted.filter((i) => i.memoryStatus === 'synced').length

  return (
    <section className="card overflow-hidden" aria-label="Interaction timeline">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <h2 className="text-[12.5px] font-semibold text-ink">Interaction timeline</h2>
          <span className="rounded border border-line bg-[#14171b] px-1.5 py-px font-mono text-[10px] text-ink-3">
            {sorted.length}
          </span>
        </div>
        <span className="text-[10.5px] text-ink-3">
          {sorted.length ? `${synced} of ${sorted.length} memories synced` : 'Nothing captured yet'}
        </span>
      </header>

      <Composer dealId={dealId} onSaved={onSaved} />

      {sorted.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No interactions yet"
          description="Log the first call, email or note above. DealMind uses these to brief you and answer questions with evidence."
        />
      ) : (
        <ol className="relative px-4 py-4">
          <span className="absolute top-6 bottom-6 left-[27px] w-px bg-line" aria-hidden="true" />
          {sorted.map((item) => {
            const meta = TYPE_META[item.type] ?? TYPE_META.note
            const Icon = meta.icon
            const isFlash = flash === item.id
            return (
              <li
                key={item.id}
                ref={(node) => {
                  if (node) itemRefs.current.set(item.id, node)
                  else itemRefs.current.delete(item.id)
                }}
                className="relative pb-5 pl-10 last:pb-0"
              >
                <span
                  className={cx(
                    'absolute top-0 left-0 z-10 flex size-7 items-center justify-center rounded-full border bg-[#101215] transition-colors duration-300',
                    isFlash ? 'border-brand ring-4 ring-brand/20' : 'border-line-2',
                  )}
                >
                  <Icon className={cx('size-3.5', meta.color)} />
                </span>

                <article
                  className={cx(
                    'rounded-lg border px-3.5 py-3 transition-colors duration-500',
                    isFlash ? 'border-[#3b3a7a] bg-[#14131f]' : 'border-line bg-[#0d0f12] hover:border-line-2',
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone="neutral">{interactionLabel(item.type)}</Badge>
                        <h3 className="text-[12.5px] font-medium text-ink">{item.title || interactionLabel(item.type)}</h3>
                      </div>
                      <p className="mt-1 text-[10.5px] text-ink-3">
                        {formatDate(item.date)} · {formatTime(item.date)}
                        {item.duration ? ` · ${item.duration} min` : ''}
                        {item.author ? ` · ${item.author}` : ''}
                      </p>
                    </div>
                    <span className="font-mono text-[10px] text-ink-3">{item.id}</span>
                  </div>

                  <p className="mt-2 text-[12px] leading-[1.65] whitespace-pre-line text-ink-2">{item.content}</p>

                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line/70 pt-2">
                    <MemoryStatus status={item.memoryStatus} />
                    {(item.tags ?? []).map((tag) => (
                      <span key={tag} className="text-[10px] text-ink-3">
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
