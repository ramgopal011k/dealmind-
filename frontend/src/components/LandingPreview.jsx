import { useState } from 'react'
import { AlertTriangle, Check, CircleDot, FileText, MessageSquare } from 'lucide-react'
import { cx } from '../lib/format'
import { Badge } from './primitives'

const PREVIEW_TABS = [
  { id: 'brief', label: 'Brief', icon: FileText },
  { id: 'timeline', label: 'Timeline', icon: MessageSquare },
  { id: 'ask', label: 'Ask DealMind', icon: MessageSquare },
]

export default function LandingPreview() {
  const [tab, setTab] = useState('brief')

  return (
    <div
      className="card overflow-hidden border-line-2 bg-panel shadow-[0_24px_64px_-28px_rgba(20,23,28,0.22)]"
      aria-label="Interactive DealMind workspace preview"
    >
      {/* window chrome */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1.5" aria-hidden="true">
            <span className="size-2.5 rounded-full bg-line-2" />
            <span className="size-2.5 rounded-full bg-line-2" />
            <span className="size-2.5 rounded-full bg-line-2" />
          </span>
          <span className="ml-2 font-mono text-[11.5px] text-ink-3">
            Acme Technologies · Proposal
          </span>
        </div>
        <span className="sample-tag">Sample preview</span>
      </div>

      {/* mini deal header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-panel px-5 py-3.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-display text-[17px] font-semibold tracking-[-0.02em] text-ink">
              Acme Technologies
            </p>
            <Badge tone="brand">Proposal</Badge>
            <Badge tone="bad" dot>At Risk</Badge>
          </div>
          <p className="mt-0.5 text-[12px] text-ink-3">
            Sample workspace record · Fictional data for preview
          </p>
        </div>
        <div className="sm:text-right">
          <p className="eyebrow">Deal value</p>
          <p className="num text-[17px] font-semibold text-ink">₹15,00,000</p>
        </div>
      </div>

      {/* interactive tab bar */}
      <div
        role="tablist"
        aria-label="Preview sections"
        className="flex items-center gap-1 border-b border-line bg-inset px-4 py-1.5"
      >
        {PREVIEW_TABS.map(({ id, label, icon: Icon }) => {
          const active = tab === id
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(id)}
              className={cx(
                'inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12.5px] font-medium transition-colors',
                active
                  ? 'bg-panel text-brand-2 shadow-[inset_0_0_0_1px_var(--dm-brand-border)]'
                  : 'text-ink-2 hover:bg-hover hover:text-ink',
              )}
            >
              <Icon className={cx('size-3.5', active ? 'text-brand-2' : 'text-ink-3')} aria-hidden="true" />
              {label}
            </button>
          )
        })}
      </div>

      {/* tab body */}
      <div className="min-h-[270px] space-y-4 p-5">
        {tab === 'brief' && (
          <>
            <div className="rounded-lg border border-brand-border bg-brand-soft px-3.5 py-2.5">
              <p className="text-[13.5px] font-medium text-ink">
                Security review and data residency are holding up procurement approval.
              </p>
            </div>

            <div className="rounded-lg border border-line bg-inset px-4 py-3">
              <p className="eyebrow mb-2">Customer quote</p>
              <blockquote className="font-serif text-[15.5px] leading-[1.6] text-ink">
                <span className="quote-mark">
                  &ldquo;Customer data must stay in India before procurement can sign off on the pilot.&rdquo;
                </span>
              </blockquote>
              <p className="mt-2 font-mono text-[11.5px] text-ink-3">
                Priya Nair · meeting · 10 Dec
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-bad-border bg-bad-soft px-3.5 py-2.5">
                <p className="flex items-center gap-1.5 text-[11.5px] font-semibold tracking-wide text-bad-ink uppercase">
                  <AlertTriangle className="size-3.5" aria-hidden="true" />
                  Open objection
                </p>
                <p className="mt-1 text-[13px] text-ink">Data residency confirmation pending</p>
              </div>
              <div className="rounded-lg border border-line bg-inset px-3.5 py-2.5">
                <p className="flex items-center gap-1.5 text-[11.5px] font-semibold tracking-wide text-ink-3 uppercase">
                  <CircleDot className="size-3.5 text-brand" aria-hidden="true" />
                  Commitment
                </p>
                <p className="mt-1 text-[13px] text-ink">Send compliance brief before next call</p>
              </div>
            </div>
          </>
        )}

        {tab === 'timeline' && (
          <div className="space-y-3">
            {[
              {
                type: 'meeting',
                date: '10 Dec',
                title: 'Security review walkthrough',
                body: 'Priya Nair: "Customer data must stay in India before procurement can sign off on the pilot."',
              },
              {
                type: 'call',
                date: '06 Dec',
                title: 'Discovery follow-up',
                body: 'Sandeep Rao requested a shorter pilot scope to run with one engineering team first.',
              },
            ].map((item) => (
              <div key={item.title} className="rounded-lg border border-line bg-inset px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11.5px] text-ink-3 uppercase">{item.type}</span>
                  <span className="font-mono text-[11.5px] text-ink-3">{item.date}</span>
                </div>
                <p className="mt-1 text-[13.5px] font-semibold text-ink">{item.title}</p>
                <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{item.body}</p>
              </div>
            ))}
          </div>
        )}

        {tab === 'ask' && (
          <div className="space-y-3">
            <div className="ml-auto max-w-[85%] rounded-xl border border-brand-border bg-brand-soft px-3.5 py-2.5 text-[13px] text-ink">
              What is blocking procurement right now?
            </div>
            <div className="rounded-xl border border-line bg-inset px-4 py-3">
              <p className="font-serif text-[14.5px] leading-[1.6] text-ink">
                <span className="quote-mark">
                  &ldquo;Customer data must stay in India before procurement can sign off on the pilot.&rdquo;
                </span>
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <span className="chip font-mono text-[11px]">meeting · 10 Dec</span>
                <span className="inline-flex items-center gap-1 text-[11.5px] text-good-ink">
                  <Check className="size-3.5" aria-hidden="true" />
                  Grounded in recorded interaction
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
