import { createPortal } from 'react-dom'
import { useMemo, useState } from 'react'
import { Check, Copy, FileText, Printer, Share2 } from 'lucide-react'
import {
  DEFAULT_EXPORT_OPTIONS,
  EXPORT_PREVIEW_LABEL,
  extractCustomerQuotes,
  formatBriefExport,
} from '../lib/exportDeal'
import { cx } from '../lib/format'
import { useConnection } from '../lib/useConnection'
import { Modal, useToast } from './primitives'

const FORMATS = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'slack', label: 'Slack' },
  { id: 'pdf', label: 'Paper PDF' },
]

const TOGGLES = [
  { key: 'includeInternalNotes', label: 'Internal notes' },
  { key: 'includeRiskLevels', label: 'Risk levels' },
  { key: 'includeConcerns', label: 'Concerns' },
  { key: 'includeFullTranscripts', label: 'Full transcripts' },
]

export default function ExportBriefModal({ open, deal, brief, onClose }) {
  // Unmount form state on close so sensitive export options never carry over.
  return open ? <OpenExport deal={deal} brief={brief} onClose={onClose} /> : null
}

function OpenExport({ deal, brief, onClose }) {
  const { account, path } = useConnection()
  const { push } = useToast()
  const [format, setFormat] = useState('whatsapp')
  const [options, setOptions] = useState(() => ({ ...DEFAULT_EXPORT_OPTIONS }))
  const [copied, setCopied] = useState(false)

  const dealUrl = useMemo(() => {
    if (!deal?.id) return ''
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    return `${origin}${path(`/deals/${deal.id}`)}`
  }, [deal?.id, path])

  const previewText = useMemo(
    () =>
      formatBriefExport({
        format: format === 'pdf' ? 'whatsapp' : format,
        deal,
        brief,
        dealUrl,
        options,
        currentUserName: account?.full_name ?? null,
      }),
    [format, deal, brief, dealUrl, options, account?.full_name],
  )

  const customerQuotes = useMemo(
    () =>
      extractCustomerQuotes({
        deal,
        brief,
        currentUserName: account?.full_name ?? null,
      }),
    [deal, brief, account?.full_name],
  )

  const toggleOption = (key) => {
    setCopied(false)
    setOptions((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(previewText)
      setCopied(true)
      push({
        title: `Copied for ${format === 'slack' ? 'Slack' : 'WhatsApp'}`,
        description: EXPORT_PREVIEW_LABEL,
        tone: 'good',
      })
      setTimeout(() => setCopied(false), 1800)
    } catch {
      push({
        title: 'Could not copy automatically',
        description: 'Select the preview text and copy manually.',
        tone: 'error',
      })
    }
  }

  const handlePrint = () => {
    window.print()
  }

  return (
    <>
    {format === 'pdf' && createPortal(
      <section id="brief-print">
        <h1>{deal?.company} — Brief</h1>
        <p>{EXPORT_PREVIEW_LABEL}</p>
        <pre>{previewText}</pre>
      </section>, document.body,
    )}
    <Modal
      open
      onClose={onClose}
      title="Share & export Brief"
      width="max-w-2xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={onClose} className="btn btn-ghost">
            Close
          </button>
          {format === 'pdf' ? (
            <button type="button" onClick={handlePrint} className="btn btn-primary">
              <Printer className="size-4" aria-hidden="true" />
              Print / Save PDF
            </button>
          ) : (
            <button type="button" onClick={handleCopy} className="btn btn-primary">
              {copied ? (
                <Check className="size-4" aria-hidden="true" />
              ) : (
                <Copy className="size-4" aria-hidden="true" />
              )}
              {copied ? 'Copied' : `Copy for ${format === 'slack' ? 'Slack' : 'WhatsApp'}`}
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        <div
          role="note"
          className="flex items-center gap-2 rounded-lg border border-warn-border bg-warn-soft px-3.5 py-2 text-[13px] font-medium text-warn-ink"
        >
          <Share2 className="size-4 shrink-0" aria-hidden="true" />
          <span>{EXPORT_PREVIEW_LABEL}</span>
        </div>

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Export format">
          {FORMATS.map((tab) => {
            const active = format === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setFormat(tab.id)
                  setCopied(false)
                }}
                className={cx(
                  'rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors',
                  active
                    ? 'border-brand-border bg-brand-soft text-brand-2'
                    : 'border-line bg-inset text-ink-2 hover:bg-hover hover:text-ink',
                )}
              >
                {tab.label}
              </button>
            )
          })}
        </div>

        <fieldset className="rounded-lg border border-line bg-inset p-3.5">
          <legend className="px-1 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">
            Include optional sections (off by default)
          </legend>
          <p className="mb-2.5 text-[12.5px] text-ink-3">
            Default export includes open objections (blockers), customer quotes ({customerQuotes.length}), and the deal link.
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {TOGGLES.map(({ key, label }) => (
              <label
                key={key}
                className="flex cursor-pointer items-center gap-2 rounded-md border border-line bg-panel px-2.5 py-1.5 text-[13px] text-ink"
              >
                <input
                  type="checkbox"
                  checked={options[key]}
                  onChange={() => toggleOption(key)}
                  className="size-4 rounded border-line-2 accent-[var(--dm-brand)]"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {format === 'pdf' ? (
          <div className="print-paper-sheet rounded-xl border border-line bg-white p-5 text-[#14171c]">
            <div className="mb-3 flex items-center gap-2 border-b border-[#dfe3e8] pb-2">
              <FileText className="size-4 text-[#1f4b7a]" aria-hidden="true" />
              <h3 className="font-display text-[16px] font-semibold">{deal?.company ?? 'Deal'} — Brief</h3>
            </div>
            <p className="mb-3 text-[12px] font-medium text-[#92400e]">{EXPORT_PREVIEW_LABEL}</p>
            <pre className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-[#14171c]">
              {previewText}
            </pre>
          </div>
        ) : (
          <div>
            <label htmlFor="export-preview-text" className="eyebrow mb-1.5 block">
              Preview
            </label>
            <textarea
              id="export-preview-text"
              aria-label="Export preview"
              readOnly
              value={previewText}
              rows={11}
              className="field font-mono text-[12.5px] leading-relaxed"
            />
          </div>
        )}
      </div>
    </Modal>
    </>
  )
}
