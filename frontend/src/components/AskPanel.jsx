import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUp, AlertTriangle, RotateCcw, Sparkles } from 'lucide-react'
import { useConnection } from '../lib/useConnection'
import { cx } from '../lib/format'
import { CiteChip } from './Cite'

const DEFAULT_QUESTIONS = [
  'What did this customer say about security?',
  'Why was the purchase postponed?',
  'What objections remain unresolved?',
  'What should I discuss in the next meeting?',
]

let seq = 0
const nextId = () => `m${++seq}`

function AnswerBody({ text }) {
  const lines = String(text || '').split('\n')
  return (
    <div className="space-y-1">
      {lines.map((line, i) => {
        const trimmed = line.trim()
        if (!trimmed) return null
        if (trimmed.startsWith('•')) {
          return (
            <p key={i} className="flex gap-1.5 text-[12px] leading-relaxed text-ink-2">
              <span className="mt-1.5 size-1 shrink-0 rounded-full bg-brand" />
              <span>{trimmed.replace(/^•\s*/, '')}</span>
            </p>
          )
        }
        return (
          <p key={i} className="text-[12px] leading-relaxed text-ink-2">
            {trimmed}
          </p>
        )
      })}
    </div>
  )
}

export default function AskPanel({ dealId, company, interactionCount = 0, suggestedQuestions = [], question, onQuestionHandled, onCite }) {
  const { isDemo, api: { askDealMind } } = useConnection()
  const [messages, setMessages] = useState(() => [
    {
      id: nextId(),
      role: 'assistant',
      intro: true,
      text: `I have read ${interactionCount} interaction${interactionCount === 1 ? '' : 's'} on ${company}. Ask about security, the budget freeze, objections or what to raise in the next meeting — every answer cites the interaction it came from.`,
    },
  ])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const scrollRef = useRef(null)
  const handled = useRef(null)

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
        setMessages((list) => [
          ...list,
          {
            id: nextId(),
            role: 'assistant',
            error: true,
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

  // A question asked from the briefing panel lands here.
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
      className="card flex min-h-[420px] flex-col overflow-hidden xl:sticky xl:top-[72px] xl:h-[calc(100dvh-96px)] xl:min-h-[520px]"
      aria-label="Ask DealMind"
    >
      <header className="flex items-center justify-between gap-2 border-b border-line px-3.5 py-3">
        <div className="flex items-center gap-2">
          <span className="flex size-6 items-center justify-center rounded-md border border-[#34317a] bg-[#17162b]">
            <Sparkles className="size-3 text-brand-2" />
          </span>
          <div>
            <h2 className="text-[12px] font-semibold text-ink">Ask DealMind</h2>
            <p className="text-[10px] text-ink-3">Answers cite recorded interactions</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span
            className={cx(
              'rounded border px-1.5 py-px text-[9.5px] font-medium',
              isDemo ? 'border-[#4a3a17] bg-[#1c1709] text-[#f7c46c]' : 'border-[#1d4536] bg-[#0f2419] text-[#6ee7b7]',
            )}
          >
            {isDemo ? 'Demo engine' : 'Grounded'}
          </span>
          <button
            type="button"
            onClick={reset}
            disabled={messages.length <= 1 || busy}
            className="rounded p-1 text-ink-3 transition-colors hover:bg-[#171a1f] hover:text-ink disabled:opacity-40"
            aria-label="Clear conversation"
            title="Clear conversation"
          >
            <RotateCcw className="size-3.5" />
          </button>
        </div>
      </header>

      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3.5">
        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="flex justify-end">
              <p className="max-w-[85%] rounded-lg rounded-br-sm border border-[#34317a] bg-[#1b1a33] px-2.5 py-1.5 text-[12px] leading-relaxed text-[#dcdaff]">
                {m.text}
              </p>
            </div>
          ) : (
            <div key={m.id} className="flex gap-2">
              <span
                className={cx(
                  'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded border',
                  m.error ? 'border-[#4d2229] bg-[#2a1417]' : 'border-[#34317a] bg-[#17162b]',
                )}
              >
                {m.error ? (
                  <AlertTriangle className="size-2.5 text-[#fb9aa6]" />
                ) : (
                  <Sparkles className="size-2.5 text-brand-2" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div
                  className={cx(
                    'rounded-lg rounded-tl-sm border px-2.5 py-2',
                    m.error ? 'border-[#4d2229] bg-[#1a1114]' : 'border-line bg-[#0d0f12]',
                  )}
                >
                  <AnswerBody text={m.text} />
                  {m.error && m.question && (
                    <button
                      type="button"
                      onClick={() => ask(m.question)}
                      className="mt-2 text-[11px] font-medium text-[#fb9aa6] hover:underline"
                    >
                      Retry question
                    </button>
                  )}
                  {m.evidence?.length > 0 && (
                    <div className="mt-2 space-y-1 border-t border-line/70 pt-2">
                      <p className="eyebrow text-[9px]">Evidence</p>
                      {m.evidence.map((e, i) => (
                        <div key={`${e.interactionId}-${i}`} className="flex items-start gap-1.5">
                          <CiteChip id={e.interactionId} onClick={onCite} />
                          <p className="line-clamp-2 flex-1 text-[10.5px] leading-snug text-ink-3">{e.snippet}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {!m.intro && !m.error && (
                  <p className="mt-1 flex items-center gap-1.5 text-[9.5px] text-ink-3">
                    <span className="size-1 rounded-full bg-good" />
                    {m.confidence ? `${m.confidence} confidence` : 'Grounded in memory'}
                  </p>
                )}
              </div>
            </div>
          ),
        )}

        {busy && (
          <div className="flex gap-2">
            <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded border border-[#34317a] bg-[#17162b]">
              <Sparkles className="size-2.5 animate-pulse text-brand-2" />
            </span>
            <div className="flex items-center gap-1 rounded-lg border border-line bg-[#0d0f12] px-3 py-2.5">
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
        <div className="border-t border-line px-3 py-2">
          <p className="eyebrow mb-1.5 text-[9px]">Try asking</p>
          <div className="flex flex-wrap gap-1">
            {prompts.slice(0, 4).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => ask(q)}
                disabled={busy}
                className="rounded-full border border-line bg-[#0f1216] px-2 py-1 text-left text-[10.5px] text-ink-2 transition-colors hover:border-[#34317a] hover:bg-[#15142a] hover:text-brand-2 disabled:opacity-50"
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
        className="border-t border-line p-2.5"
      >
        <div className="flex items-end gap-1.5">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask about ${company}…`}
            aria-label="Ask DealMind a question"
            className="h-8 min-w-0 flex-1 rounded-md border border-line bg-[#0a0c0e] px-2.5 text-[12px] text-ink placeholder:text-ink-3 hover:border-line-2 focus:border-[#3b3a7a] focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="btn btn-primary size-8 shrink-0 p-0"
            aria-label="Send question"
          >
            <ArrowUp className="size-3.5" />
          </button>
        </div>
        <p className="mt-1.5 px-0.5 text-[9.5px] text-ink-3">
          Answers are generated from this deal’s memory. Verify before customer-facing use.
        </p>
      </form>
    </section>
  )
}
