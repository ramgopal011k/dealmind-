import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowUp, MessageSquare, RotateCcw } from 'lucide-react'
import { useConnection } from '../lib/useConnection'
import { cx } from '../lib/format'
import { CiteChip } from './Cite'
import { Quote } from './Quote'

const DEFAULT_QUESTIONS = [
  'What did this customer say about security?',
  'Why was the purchase postponed?',
  'What objections remain unresolved?',
  'What should I discuss in the next meeting?',
]

let seq = 0
const nextId = () => `m${++seq}`

function formatQuotaResetNotice(resetsAt, retryAfter) {
  if (resetsAt) {
    const dt = new Date(resetsAt)
    if (!Number.isNaN(dt.getTime())) {
      const utcTime = dt.toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'UTC',
      })
      const utcDate = dt.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      })
      return `Resets at ${utcTime} UTC on ${utcDate}. Saving interactions is unaffected.`
    }
  }
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    const minutes = Math.ceil(retryAfter / 60)
    if (minutes >= 60) {
      const hours = Math.ceil(minutes / 60)
      return `Try again in about ${hours} hour${hours === 1 ? '' : 's'}. Saving interactions is unaffected.`
    }
    return `Try again in about ${minutes} minute${minutes === 1 ? '' : 's'}. Saving interactions is unaffected.`
  }
  return null
}

function AnswerBody({ text }) {
  const lines = String(text || '').split('\n')
  return (
    <div className="space-y-1.5">
      {lines.map((line, i) => {
        const trimmed = line.trim()
        if (!trimmed) return null
        if (trimmed.startsWith('•')) {
          return (
            <p key={i} className="flex gap-2 text-[13.5px] leading-relaxed text-ink-2">
              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand" />
              <span>{trimmed.replace(/^•\s*/, '')}</span>
            </p>
          )
        }
        return (
          <p key={i} className="text-[13.5px] leading-relaxed text-ink-2">
            {trimmed}
          </p>
        )
      })}
    </div>
  )
}

export default function AskPanel({
  dealId,
  company,
  interactions = [],
  interactionCount = 0,
  suggestedQuestions = [],
  question,
  onQuestionHandled,
  onCite,
  embedded = false,
}) {
  const { isDemo, api: { askDealMind } } = useConnection()
  const interactionMap = new Map(interactions.map((item) => [item.id, item]))
  const buildIntro = (count, name) =>
    `I have read ${count} interaction${count === 1 ? '' : 's'} on ${name}. Ask about security, timing, objections, or next steps — every answer cites the exact Interaction it came from.`
  const [messages, setMessages] = useState(() => [
    {
      id: nextId(),
      role: 'assistant',
      intro: true,
      text: buildIntro(interactionCount, company),
    },
  ])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const scrollRef = useRef(null)
  const handled = useRef(null)

  useEffect(() => {
    setMessages((list) => {
      if (!list.length || !list[0].intro) return list
      const nextText = buildIntro(interactionCount, company)
      if (list[0].text === nextText) return list
      return [{ ...list[0], text: nextText }, ...list.slice(1)]
    })
  }, [interactionCount, company])

  const ask = useCallback(
    async (raw) => {
      const q = String(raw || '').trim()
      if (!q) return
      setInput('')
      setBusy(true)
      setMessages((list) => [...list, { id: nextId(), role: 'user', text: q }])
      try {
        const res = await askDealMind(dealId, q)
        setMessages((list) => [
          ...list,
          {
            id: nextId(),
            role: 'assistant',
            text: res.answer || 'The assistant returned an empty response.',
            evidence: res.evidence ?? [],
            confidence: res.confidence,
          },
        ])
      } catch (err) {
        const quotaNotice =
          err?.status === 429 ? formatQuotaResetNotice(err?.resetsAt, err?.retryAfter) : null
        setMessages((list) => [
          ...list,
          {
            id: nextId(),
            role: 'assistant',
            error: true,
            quotaExceeded: Boolean(quotaNotice),
            quotaNotice,
            question: q,
            text: err?.message || 'The assistant could not answer that question.',
          },
        ])
      } finally {
        setBusy(false)
      }
    },
    [dealId, askDealMind],
  )

  useEffect(() => {
    if (!question || handled.current === question.id) return
    handled.current = question.id
    ask(question.text)
    onQuestionHandled?.()
  }, [question, ask, onQuestionHandled])

  useEffect(() => {
    const node = scrollRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [messages, busy])

  const reset = () => {
    setMessages((list) => list.slice(0, 1))
    setInput('')
  }

  const prompts = suggestedQuestions.length ? suggestedQuestions : DEFAULT_QUESTIONS
  const showPrompts = messages.length <= 2

  return (
    <section
      className={cx(
        'flex flex-col overflow-hidden',
        embedded
          ? 'h-full min-h-0 flex-1 bg-panel'
          : 'card min-h-[460px] xl:sticky xl:top-[84px] xl:h-[calc(100dvh-108px)] xl:min-h-[540px]',
      )}
      aria-label="Ask DealMind"
    >
      <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-lg border border-brand-border bg-brand-soft">
            <MessageSquare className="size-4 text-brand-2" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-display text-[15px] font-semibold text-ink">Ask DealMind</h2>
            <p className="text-[12px] text-ink-3">Answers cite recorded interactions</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span
            className={cx(
              'rounded-md border px-2 py-0.5 text-[11.5px] font-semibold',
              isDemo
                ? 'border-warn-border bg-warn-soft text-warn-ink'
                : 'border-good-border bg-good-soft text-good-ink',
            )}
          >
            {isDemo ? 'Sample data' : 'Grounded'}
          </span>
          <button
            type="button"
            onClick={reset}
            disabled={messages.length <= 1 || busy}
            className="rounded-lg p-1.5 text-ink-3 transition-colors hover:bg-hover hover:text-ink disabled:opacity-40"
            aria-label="Clear conversation"
            title="Clear conversation"
          >
            <RotateCcw className="size-4" />
          </button>
        </div>
      </header>

      <div ref={scrollRef} className="flex-1 space-y-3.5 overflow-y-auto px-4 py-4">
        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="flex justify-end">
              <p className="max-w-[85%] rounded-xl rounded-br-sm border border-brand-border bg-brand-soft px-3.5 py-2 text-[13.5px] leading-relaxed text-ink">
                {m.text}
              </p>
            </div>
          ) : (
            <div key={m.id} className="flex gap-2.5">
              <span
                className={cx(
                  'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border',
                  m.error ? 'border-bad-border bg-bad-soft' : 'border-brand-border bg-brand-soft',
                )}
              >
                {m.error ? (
                  <AlertTriangle className="size-3.5 text-bad-ink" />
                ) : (
                  <MessageSquare className="size-3.5 text-brand-2" aria-hidden="true" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div
                  className={cx(
                    'rounded-xl rounded-tl-sm border px-3.5 py-2.5',
                    m.error ? 'border-bad-border bg-bad-soft' : 'border-line bg-inset',
                  )}
                >
                  <AnswerBody text={m.text} />
                  {m.error && m.quotaNotice && (
                    <p
                      data-testid="quota-reset-notice"
                      role="status"
                      className="mt-1.5 text-[12px] font-medium text-bad-ink"
                    >
                      {m.quotaNotice}
                    </p>
                  )}
                  {m.error && m.question && !m.quotaExceeded && (
                    <button
                      type="button"
                      onClick={() => ask(m.question)}
                      className="mt-2 text-[12.5px] font-semibold text-bad-ink hover:underline"
                    >
                      Retry question
                    </button>
                  )}
                  {m.evidence?.length > 0 && (
                    <div className="mt-3 space-y-2 border-t border-line pt-2.5">
                      <p className="eyebrow">Citations</p>
                      {m.evidence.map((e, i) =>
                        e.snippet ? (
                          <Quote
                            key={`${e.interactionId}-${i}`}
                            quote={e.snippet}
                            interactionId={e.interactionId}
                            interaction={interactionMap.get(e.interactionId)}
                            contactName={e.contactName}
                            type={e.type}
                            date={e.date}
                            onClick={onCite}
                          />
                        ) : (
                          <div key={`${e.interactionId}-${i}`} className="flex items-start gap-2">
                            <CiteChip id={e.interactionId} onClick={onCite} />
                          </div>
                        ),
                      )}
                    </div>
                  )}
                </div>
                {!m.intro && !m.error && (
                  <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-ink-3">
                    <span className="size-1.5 rounded-full bg-good" />
                    {m.confidence ? `${m.confidence} confidence` : 'Grounded in recorded interactions'}
                  </p>
                )}
              </div>
            </div>
          ),
        )}

        {busy && (
          <div className="flex gap-2.5">
            <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border border-brand-border bg-brand-soft">
              <MessageSquare className="size-3.5 text-brand-2" aria-hidden="true" />
            </span>
            <div className="flex items-center gap-1.5 rounded-xl border border-line bg-inset px-3.5 py-3">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="size-1.5 rounded-full bg-ink-3"
                  style={{ animation: 'blink 1.2s infinite', animationDelay: `${i * 160}ms` }}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {showPrompts && (
        <div className="border-t border-line px-4 py-2.5">
          <p className="eyebrow mb-2">Try asking</p>
          <div className="flex flex-wrap gap-1.5">
            {prompts.slice(0, 4).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => ask(q)}
                disabled={busy}
                className="rounded-full border border-line-2 bg-inset px-2.5 py-1 text-left text-[12px] text-ink-2 transition-colors hover:border-brand-border hover:bg-brand-soft hover:text-brand-2 disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          ask(input)
        }}
        className="border-t border-line p-3"
      >
        <div className="flex items-center gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask about ${company}…`}
            aria-label="Ask DealMind a question"
            className="h-10 min-w-0 flex-1 rounded-lg border border-line-2 bg-inset px-3 text-[13.5px] text-ink placeholder:text-ink-3 hover:border-brand-border focus:border-brand focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="btn btn-primary size-10 shrink-0 p-0"
            aria-label="Send question"
          >
            <ArrowUp className="size-4" />
          </button>
        </div>
        <p className="mt-2 px-0.5 text-[11.5px] text-ink-3">
          Verify cited interactions before customer-facing use.
        </p>
      </form>
    </section>
  )
}
