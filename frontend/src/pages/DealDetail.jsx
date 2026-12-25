import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Building2,
  CalendarClock,
  CircleAlert,
  CircleCheck,
  CircleDot,
  FileText,
  Globe,
  MapPin,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Plus,
  RotateCcw,
  ShieldAlert,
  UserRound,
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
  formatDate,
  formatRelative,
  severityTone,
  stageTone,
  statusTone,
} from '../lib/format'
import { Badge, EmptyState, ErrorState, Field, Modal, Skeleton, Spinner, useToast } from '../components/primitives'
import { CiteChip } from '../components/Cite'
import { Quote } from '../components/Quote'
import { HealthRingGauge } from '../components/Charts'
import BriefingPanel from '../components/Briefing'
import Timeline from '../components/Timeline'
import AskPanel from '../components/AskPanel'

const SEV_DOT = {
  critical: 'bg-bad',
  high: 'bg-bad',
  medium: 'bg-warn',
  low: 'bg-ink-3',
}

function HeaderSkeleton() {
  return (
    <div className="card p-6">
      <div className="flex items-start gap-4">
        <Skeleton className="size-12 rounded-xl" />
        <div className="flex-1 space-y-2.5">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-3.5 w-80" />
        </div>
        <Skeleton className="h-10 w-32" />
      </div>
      <Skeleton className="mt-5 h-3.5 w-full max-w-2xl" />
      <div className="mt-5 grid grid-cols-2 gap-4 border-t border-line pt-4 sm:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-12" />
        ))}
      </div>
    </div>
  )
}

function Stat({ label, value, hint, tone = 'neutral' }) {
  return (
    <div className="min-w-0">
      <p className="eyebrow">{label}</p>
      <p
        className={cx(
          'num mt-1.5 truncate text-[18px] leading-tight font-semibold',
          tone === 'bad' ? 'text-bad-ink' : tone === 'good' ? 'text-good-ink' : 'text-ink',
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 truncate text-[12px] text-ink-3">{hint}</p>}
    </div>
  )
}

function signalBadge(status, openLabel = 'open') {
  if (status === 'resolved') return <Badge tone="good">resolved</Badge>
  if (status === 'dismissed') return <Badge tone="neutral">dismissed</Badge>
  return <Badge tone={openLabel === 'unresolved' ? 'bad' : 'warn'}>{openLabel}</Badge>
}

function SignalActions({ item, busy, onUpdateStatus }) {
  if (!onUpdateStatus) return null
  const isOpen = item.status === 'open'
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {isOpen ? (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => onUpdateStatus(item.id, 'resolved')}
            className="inline-flex items-center gap-1 rounded-md border border-good-border bg-good-soft px-2 py-0.5 text-[11.5px] font-medium text-good-ink transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <CircleCheck className="size-3" aria-hidden="true" />
            Resolve
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onUpdateStatus(item.id, 'dismissed')}
            className="inline-flex items-center gap-1 rounded-md border border-line-2 bg-raised px-2 py-0.5 text-[11.5px] font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink disabled:opacity-50"
          >
            <X className="size-3" aria-hidden="true" />
            Dismiss
          </button>
        </>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => onUpdateStatus(item.id, 'open')}
          className="inline-flex items-center gap-1 rounded-md border border-line-2 bg-raised px-2 py-0.5 text-[11.5px] font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink disabled:opacity-50"
        >
          <RotateCcw className="size-3" aria-hidden="true" />
          Reopen
        </button>
      )}
    </div>
  )
}

function EditDealModal({ open, deal, onClose, onSave }) {
  const cleanMeta = (value) => (value && value !== '—' ? value : '')
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  useEffect(() => {
    if (!open || !deal) return
    setForm({
      company: deal.company ?? '',
      value: deal.value ?? 0,
      stage: deal.stage ?? STAGES[0],
      status: deal.recordedStatus ?? deal.status ?? STATUSES[0],
      healthScore: typeof deal.healthScore === 'number' ? String(deal.healthScore) : '',
      industry: cleanMeta(deal.industry),
      location: cleanMeta(deal.location),
      employees: cleanMeta(deal.employees),
      website: deal.website ?? '',
      summary: deal.summary ?? '',
    })
    setFormError('')
    setSaving(false)
  }, [open, deal])

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  const submit = async (e) => {
    e?.preventDefault()
    const companyName = String(form.company ?? '').trim()
    if (!companyName) {
      setFormError('Company name is required.')
      return
    }
    const dealValue = Number(form.value)
    if (!Number.isFinite(dealValue) || dealValue < 0) {
      setFormError('Deal value must be zero or greater.')
      return
    }
    let healthScore = null
    if (String(form.healthScore ?? '').trim() !== '') {
      const parsed = Number(form.healthScore)
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100) {
        setFormError('Health score must be a whole number from 0 to 100.')
        return
      }
      healthScore = parsed
    }

    setSaving(true)
    setFormError('')
    try {
      await onSave({
        company_name: companyName,
        deal_value: dealValue,
        stage: form.stage,
        status: form.status,
        health_score: healthScore,
        industry: String(form.industry ?? '').trim() || null,
        location: String(form.location ?? '').trim() || null,
        employees: String(form.employees ?? '').trim() || null,
        website: String(form.website ?? '').trim() || null,
        summary: String(form.summary ?? '').trim() || null,
      })
      onClose()
    } catch (err) {
      setFormError(err?.message || 'Could not update deal.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={saving ? undefined : onClose}
      title="Edit deal"
      description="Update deal attributes, stage, status, and customer company context."
      size="lg"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={saving} className="btn btn-ghost">
            Cancel
          </button>
          <button type="submit" form="edit-deal-form" disabled={saving} className="btn btn-primary">
            {saving && <Spinner className="size-3.5" />}
            Save changes
          </button>
        </>
      }
    >
      <form id="edit-deal-form" onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Company name" htmlFor="edit-company">
            <input
              id="edit-company"
              className="input"
              value={form.company ?? ''}
              onChange={set('company')}
              required
            />
          </Field>
          <Field label="Deal value (INR)" htmlFor="edit-value">
            <input
              id="edit-value"
              type="number"
              min="0"
              step="0.01"
              className="input num"
              value={form.value ?? ''}
              onChange={set('value')}
              required
            />
          </Field>
          <Field label="Stage" htmlFor="edit-stage">
            <select id="edit-stage" className="input" value={form.stage ?? STAGES[0]} onChange={set('stage')}>
              {STAGES.map((stage) => (
                <option key={stage} value={stage}>
                  {stage}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status" htmlFor="edit-status">
            <select id="edit-status" className="input" value={form.status ?? STATUSES[0]} onChange={set('status')}>
              {STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Health score (0-100)" htmlFor="edit-health">
            <input
              id="edit-health"
              type="number"
              min="0"
              max="100"
              step="1"
              className="input num"
              placeholder="Optional"
              value={form.healthScore ?? ''}
              onChange={set('healthScore')}
            />
          </Field>
          <Field label="Industry" htmlFor="edit-industry">
            <input
              id="edit-industry"
              className="input"
              value={form.industry ?? ''}
              onChange={set('industry')}
            />
          </Field>
          <Field label="Location" htmlFor="edit-location">
            <input
              id="edit-location"
              className="input"
              value={form.location ?? ''}
              onChange={set('location')}
            />
          </Field>
          <Field label="Employees" htmlFor="edit-employees">
            <input
              id="edit-employees"
              className="input"
              value={form.employees ?? ''}
              onChange={set('employees')}
            />
          </Field>
          <Field label="Website" htmlFor="edit-website">
            <input
              id="edit-website"
              className="input"
              placeholder="https://example.com"
              value={form.website ?? ''}
              onChange={set('website')}
            />
          </Field>
        </div>
        <Field label="Summary" htmlFor="edit-summary">
          <textarea
            id="edit-summary"
            rows={3}
            className="input min-h-[84px] py-2"
            value={form.summary ?? ''}
            onChange={set('summary')}
          />
        </Field>
        {formError && (
          <p role="alert" className="text-[13px] font-medium text-bad-ink">
            {formError}
          </p>
        )}
      </form>
    </Modal>
  )
}

function ConcernsCard({ concerns, interactionMap, onCite, onUpdateStatus, busyId }) {
  const open = concerns.filter((c) => c.status === 'open').length
  return (
    <section className="card flex flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <div className="flex items-center gap-2">
          <ShieldAlert className="size-4 text-bad-ink" />
          <h2 className="font-display text-[15px] font-semibold text-ink">Concerns</h2>
          <span className="num rounded-md border border-line bg-raised px-2 py-0.5 text-[11.5px] text-ink-3">
            {open} open
          </span>
        </div>
      </header>
      {concerns.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          title="No concerns extracted"
          description="Concerns appear here once interactions mention risks, blockers, or compliance requirements."
        />
      ) : (
        <ul className="divide-y divide-line/75">
          {concerns.map((c) => {
            const isOpen = c.status === 'open'
            return (
              <li key={c.id} className="px-5 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className={cx('mt-2 size-2 shrink-0 rounded-full', SEV_DOT[c.severity] ?? 'bg-ink-3')} />
                    <div className="min-w-0">
                      <p
                        className={cx(
                          'text-[13.5px] font-semibold',
                          isOpen ? 'text-ink' : 'text-ink-3 line-through',
                        )}
                      >
                        {c.label}
                      </p>
                      {c.detail && <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{c.detail}</p>}
                    </div>
                  </div>
                  <Badge tone={severityTone(c.severity)}>{c.severity}</Badge>
                </div>
                {c.quote && (
                  <div className="mt-2 pl-4.5">
                    <Quote
                      quote={c.quote}
                      interactionId={c.sourceInteractionIds?.[0]}
                      interaction={interactionMap?.get(c.sourceInteractionIds?.[0])}
                      contactName={c.contactName}
                      onClick={onCite}
                    />
                  </div>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-2 pl-4.5">
                  {!isOpen && signalBadge(c.status)}
                  {c.raisedAt && <span className="text-[12px] text-ink-3">raised {formatDate(c.raisedAt)}</span>}
                  {c.owner && <span className="text-[12px] text-ink-3">owner {c.owner}</span>}
                  {c.dueDate && <span className="text-[12px] text-ink-3">due {formatDate(c.dueDate)}</span>}
                  {(c.sourceInteractionIds ?? []).map((id) => (
                    <CiteChip key={id} id={id} onClick={onCite} />
                  ))}
                  <div className="ml-auto">
                    <SignalActions
                      item={c}
                      busy={busyId === c.id}
                      onUpdateStatus={onUpdateStatus}
                    />
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function ObjectionsCard({ objections, interactionMap, onCite, onUpdateStatus, busyId }) {
  const sorted = [...objections].sort((a, b) => (a.status === 'open' ? -1 : 1) - (b.status === 'open' ? -1 : 1))
  const open = objections.filter((o) => o.status === 'open').length
  return (
    <section className="card flex flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <div className="flex items-center gap-2">
          <CircleAlert className="size-4 text-warn-ink" />
          <h2 className="font-display text-[15px] font-semibold text-ink">Objections</h2>
          <span className="num rounded-md border border-line bg-raised px-2 py-0.5 text-[11.5px] text-ink-3">
            {open} unresolved
          </span>
        </div>
      </header>
      {sorted.length === 0 ? (
        <EmptyState
          icon={CircleCheck}
          title="No objections on record"
          description="Objections raised in calls and emails are tracked here until they are resolved."
        />
      ) : (
        <ul className="divide-y divide-line/75">
          {sorted.map((o) => {
            const isOpen = o.status === 'open'
            return (
              <li key={o.id} className="px-5 py-3.5">
                <div className="flex items-start gap-2.5">
                  {isOpen ? (
                    <CircleDot className="mt-0.5 size-4 shrink-0 text-bad-ink" />
                  ) : (
                    <CircleCheck className={cx('mt-0.5 size-4 shrink-0', o.status === 'resolved' ? 'text-good-ink' : 'text-ink-3')} />
                  )}
                  <div className="min-w-0 flex-1">
                    <p
                      className={cx(
                        'text-[13.5px] leading-snug',
                        isOpen ? 'font-medium text-ink' : 'text-ink-3 line-through',
                      )}
                    >
                      {o.label}
                    </p>
                    {o.quote && (
                      <Quote
                        className="mt-2"
                        quote={o.quote}
                        interactionId={o.sourceInteractionIds?.[0]}
                        interaction={interactionMap?.get(o.sourceInteractionIds?.[0])}
                        contactName={o.contactName}
                        onClick={onCite}
                      />
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {signalBadge(o.status, 'unresolved')}
                      {o.owner && <span className="text-[12px] text-ink-3">owner {o.owner}</span>}
                      {o.dueDate && <span className="text-[12px] text-ink-3">due {formatDate(o.dueDate)}</span>}
                      {(o.sourceInteractionIds ?? []).map((id) => (
                        <CiteChip key={id} id={id} onClick={onCite} />
                      ))}
                      <div className="ml-auto">
                        <SignalActions
                          item={o}
                          busy={busyId === o.id}
                          onUpdateStatus={onUpdateStatus}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function CommitmentsCard({ commitments = [], interactionMap, onCite, onUpdateStatus, busyId }) {
  const sorted = [...commitments].sort((a, b) => {
    const order = { open: 0, done: 1, dismissed: 2 }
    return (order[a.status] ?? 9) - (order[b.status] ?? 9)
  })
  const openCount = sorted.filter((c) => c.status === 'open').length
  return (
    <section className="card overflow-hidden" aria-label="Commitments">
      <header className="flex items-center justify-between border-b border-line px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <h2 className="font-display text-[15px] font-semibold text-ink">Commitments</h2>
          <span className="num rounded-md border border-line bg-raised px-2 py-0.5 text-[11.5px] text-ink-3">
            {openCount} open
          </span>
        </div>
      </header>
      {sorted.length === 0 ? (
        <EmptyState
          icon={CircleCheck}
          title="No commitments on record"
          description="Promises and follow-ups from interactions appear here with their verbatim Customer Quote."
        />
      ) : (
        <ul className="divide-y divide-line/75">
          {sorted.map((c) => {
            const isOpen = c.status === 'open'
            const isBusy = busyId === c.id
            return (
              <li key={c.id} className="px-5 py-3.5">
                <div className="flex items-start gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={c.direction === 'ours' ? 'brand' : 'warn'}>
                        {c.direction === 'ours' ? 'Ours' : 'Theirs'}
                      </Badge>
                      <Badge tone={isOpen ? 'neutral' : c.status === 'done' ? 'good' : 'neutral'}>
                        {c.status}
                      </Badge>
                      {c.dueDate && (
                        <span className="num text-[12px] text-ink-3">due {formatDate(c.dueDate)}</span>
                      )}
                    </div>
                    <p
                      className={cx(
                        'mt-1.5 text-[13.5px] leading-snug',
                        isOpen ? 'font-medium text-ink' : 'text-ink-3 line-through',
                      )}
                    >
                      {c.label}
                    </p>
                    {c.quote && (
                      <Quote
                        className="mt-2"
                        quote={c.quote}
                        interactionId={c.sourceInteractionId}
                        interaction={interactionMap?.get(c.sourceInteractionId)}
                        contactName={c.contactName}
                        onClick={onCite}
                      />
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {c.sourceInteractionId && (
                        <CiteChip id={c.sourceInteractionId} onClick={onCite} />
                      )}
                      {onUpdateStatus && (
                        <div className="ml-auto flex flex-wrap items-center gap-1.5">
                          {isOpen ? (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => onUpdateStatus(c.id, 'done')}
                                className="btn btn-soft h-7 px-2.5 text-[12px]"
                              >
                                Mark done
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => onUpdateStatus(c.id, 'dismissed')}
                                className="btn btn-ghost h-7 px-2.5 text-[12px]"
                              >
                                Dismiss
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onUpdateStatus(c.id, 'open')}
                              className="btn btn-ghost h-7 px-2.5 text-[12px]"
                            >
                              Reopen
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function ContactsCard({
  contacts = [],
  unrecognizedSpeakers = [],
  workspaceContacts = [],
  busy = false,
  onLink,
  onUnlink,
}) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('')
  const [error, setError] = useState('')

  const linkedIds = new Set(contacts.map((c) => c.id))
  const availableExisting = workspaceContacts.filter((c) => !linkedIds.has(c.id))

  const quickLink = async (payload) => {
    setError('')
    try {
      await onLink?.(payload)
    } catch (err) {
      setError(err?.message || 'Could not link contact.')
    }
  }

  const submit = async (e) => {
    e.preventDefault()
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError('Contact name is required.')
      return
    }
    setError('')
    const payload = { name: trimmedName }
    if (email.trim()) payload.email = email.trim()
    if (role.trim()) payload.role = role.trim()
    try {
      await onLink?.(payload)
      setName('')
      setEmail('')
      setRole('')
      setAdding(false)
    } catch (err) {
      setError(err?.message || 'Could not add contact.')
    }
  }

  return (
    <section className="card overflow-hidden" aria-label="Contacts">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Users className="size-4 text-brand-2" aria-hidden="true" />
          <h2 className="font-display text-[15px] font-semibold text-ink">Contacts</h2>
          <span className="num rounded-md border border-line bg-raised px-2 py-0.5 text-[11.5px] text-ink-3">
            {contacts.length}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            setAdding((open) => !open)
            setError('')
          }}
          className="btn btn-ghost h-8 px-2.5 text-[12.5px]"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          {adding ? 'Close' : 'Add contact'}
        </button>
      </header>

      {adding && (
        <form onSubmit={submit} className="space-y-3 border-b border-line bg-inset px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Contact name" htmlFor="new-contact-name">
              <input
                id="new-contact-name"
                className="input h-9"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Priya Sharma"
                required
              />
            </Field>
            <Field label="Email" htmlFor="new-contact-email">
              <input
                id="new-contact-email"
                type="email"
                className="input h-9"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Optional"
              />
            </Field>
            <Field label="Role on deal" htmlFor="new-contact-role">
              <input
                id="new-contact-role"
                className="input h-9"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="e.g. Champion"
              />
            </Field>
          </div>
          {error && (
            <p role="alert" className="text-[12.5px] font-medium text-bad-ink">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy} className="btn btn-primary h-8 px-3 text-[12.5px]">
              Save contact
            </button>
            {availableExisting.length > 0 && (
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                <span className="text-[11.5px] text-ink-3">Link existing:</span>
                {availableExisting.slice(0, 4).map((existing) => (
                  <button
                    key={existing.id}
                    type="button"
                    disabled={busy}
                    onClick={() => quickLink({ contact_id: existing.id })}
                    className="rounded-full border border-line-2 bg-panel px-2.5 py-0.5 text-[11.5px] font-medium text-ink-2 transition-colors hover:border-brand-border hover:text-ink"
                  >
                    + {existing.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </form>
      )}

      {unrecognizedSpeakers.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-inset/60 px-5 py-2.5">
          <span className="text-[12px] text-ink-3">Unlinked speakers in notes:</span>
          {unrecognizedSpeakers.map((speaker) => (
            <button
              key={speaker}
              type="button"
              disabled={busy}
              onClick={() => quickLink({ name: speaker })}
              aria-label={`Add ${speaker}`}
              className="inline-flex items-center gap-1 rounded-full border border-brand-border bg-brand-soft px-2.5 py-0.5 text-[12px] font-medium text-brand-2 transition-opacity hover:opacity-85 disabled:opacity-50"
            >
              <Plus className="size-3" aria-hidden="true" />
              {speaker}
            </button>
          ))}
        </div>
      )}

      {contacts.length === 0 ? (
        <p className="px-5 py-4 text-[13px] text-ink-3">
          No contacts linked yet. Link stakeholders to attribute verbatim quotes to who said what.
        </p>
      ) : (
        <ul className="divide-y divide-line/75">
          {contacts.map((contact) => (
            <li key={contact.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13.5px] font-semibold text-ink">{contact.name}</span>
                  {contact.role && <Badge tone="neutral">{contact.role}</Badge>}
                </div>
                <p className="mt-0.5 truncate text-[12.5px] text-ink-3">
                  {[contact.title, contact.email, contact.companyName].filter(Boolean).join(' · ') || 'Linked stakeholder'}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => onUnlink?.(contact.id)}
                aria-label={`Unlink ${contact.name}`}
                className="inline-flex items-center gap-1 rounded-md border border-line-2 bg-raised px-2 py-1 text-[11.5px] font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink disabled:opacity-50"
              >
                <X className="size-3" aria-hidden="true" />
                Unlink
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default function DealDetail() {
  const { id } = useParams()
  return <DealWorkspace key={id} id={id} />
}

function DealWorkspace({ id }) {
  const {
    isDemo,
    mode,
    path,
    api: {
      getBrief,
      generateBriefing,
      getContacts,
      getDeal,
      getDealDiff,
      linkDealContact,
      unlinkDealContact,
      updateConcern,
      updateCommitment,
      updateDeal,
      updateObjection,
    },
  } = useConnection()
  const toast = useToast()
  const location = useLocation()
  const navigate = useNavigate()
  const { status, data: loadedDeal, error, reload } = useAsync(() => getDeal(id), [id, mode])
  const { data: workspaceContacts = [], reload: reloadWorkspaceContacts } = useAsync(
    () => (getContacts ? getContacts() : Promise.resolve([])),
    [id, mode],
  )
  const { data: dealDiff = null, reload: reloadDealDiff } = useAsync(
    () => (getDealDiff ? getDealDiff(id) : Promise.resolve(null)),
    [id, mode],
  )
  const [localDeal, setLocalDeal] = useState(null)
  const [editOpen, setEditOpen] = useState(false)
  const [busySignalId, setBusySignalId] = useState(null)
  const [busyContacts, setBusyContacts] = useState(false)
  const [briefing, setBriefing] = useState({ status: 'idle', data: null, error: null })
  const [activeTab, setActiveTab] = useState('briefing')
  const [highlight, setHighlight] = useState({ id: null, key: 0 })
  const [question, setQuestion] = useState(null)

  useEffect(() => {
    if (loadedDeal) setLocalDeal(loadedDeal)
  }, [loadedDeal])

  const deal = localDeal ?? loadedDeal

  const handleSaveDeal = useCallback(
    async (payload) => {
      const updated = await updateDeal(id, payload)
      setLocalDeal((prev) => ({
        ...prev,
        ...updated,
        interactions: updated.interactions ?? prev?.interactions ?? [],
        concerns: updated.concerns ?? prev?.concerns ?? [],
        objections: updated.objections ?? prev?.objections ?? [],
        commitments: updated.commitments ?? prev?.commitments ?? [],
      }))
      toast.push({ title: 'Deal updated', tone: 'success' })
      reloadDealDiff()
    },
    [id, updateDeal, toast, reloadDealDiff],
  )

  const handleUpdateConcern = useCallback(
    async (concernId, nextStatus) => {
      setBusySignalId(concernId)
      try {
        const updated = await updateConcern(id, concernId, { status: nextStatus })
        setLocalDeal((prev) => {
          if (!prev) return prev
          const concerns = (prev.concerns ?? []).map((item) =>
            item.id === concernId ? { ...item, ...updated, status: updated.status ?? nextStatus } : item,
          )
          return {
            ...prev,
            concerns,
            openConcerns: concerns.filter((c) => c.status === 'open').length,
          }
        })
        toast.push({
          title: nextStatus === 'open' ? 'Concern reopened' : `Concern ${nextStatus}`,
          tone: 'success',
        })
        reloadDealDiff()
      } catch (err) {
        toast.push({
          title: 'Could not update concern',
          description: err?.message || 'Please try again.',
          tone: 'error',
        })
      } finally {
        setBusySignalId(null)
      }
    },
    [id, updateConcern, toast, reloadDealDiff],
  )

  const handleUpdateObjection = useCallback(
    async (objectionId, nextStatus) => {
      setBusySignalId(objectionId)
      try {
        const updated = await updateObjection(id, objectionId, { status: nextStatus })
        setLocalDeal((prev) => {
          if (!prev) return prev
          const objections = (prev.objections ?? []).map((item) =>
            item.id === objectionId ? { ...item, ...updated, status: updated.status ?? nextStatus } : item,
          )
          return {
            ...prev,
            objections,
            openObjections: objections.filter((o) => o.status === 'open').length,
          }
        })
        toast.push({
          title: nextStatus === 'open' ? 'Objection reopened' : `Objection ${nextStatus}`,
          tone: 'success',
        })
        reloadDealDiff()
      } catch (err) {
        toast.push({
          title: 'Could not update objection',
          description: err?.message || 'Please try again.',
          tone: 'error',
        })
      } finally {
        setBusySignalId(null)
      }
    },
    [id, updateObjection, toast, reloadDealDiff],
  )

  const handleUpdateCommitment = useCallback(
    async (commitmentId, nextStatus) => {
      setBusySignalId(commitmentId)
      try {
        const updated = await updateCommitment(id, commitmentId, { status: nextStatus })
        setLocalDeal((prev) => {
          if (!prev) return prev
          const commitments = (prev.commitments ?? []).map((item) =>
            item.id === commitmentId ? { ...item, ...updated, status: updated.status ?? nextStatus } : item,
          )
          return {
            ...prev,
            commitments,
            openCommitments: commitments.filter((c) => c.status === 'open').length,
          }
        })
        toast.push({
          title: nextStatus === 'open' ? 'Commitment reopened' : `Commitment ${nextStatus}`,
          tone: 'success',
        })
        reloadDealDiff()
      } catch (err) {
        toast.push({
          title: 'Could not update commitment',
          description: err?.message || 'Please try again.',
          tone: 'error',
        })
      } finally {
        setBusySignalId(null)
      }
    },
    [id, updateCommitment, toast, reloadDealDiff],
  )

  const loadBrief = useCallback(async () => {
    setBriefing((b) => ({ status: b.data ? 'success' : 'loading', data: b.data, error: null }))
    try {
      const data = await getBrief(id)
      setBriefing({ status: 'success', data, error: null })
    } catch (err) {
      setBriefing((b) => ({ status: b.data ? 'success' : 'error', data: b.data, error: err }))
    }
  }, [id, getBrief])

  const handleLinkContact = useCallback(
    async (payload) => {
      setBusyContacts(true)
      try {
        await linkDealContact(id, payload)
        toast.push({ title: 'Contact linked', tone: 'success' })
        reload()
        reloadWorkspaceContacts()
        loadBrief()
      } finally {
        setBusyContacts(false)
      }
    },
    [id, linkDealContact, toast, reload, reloadWorkspaceContacts, loadBrief],
  )

  const handleUnlinkContact = useCallback(
    async (contactId) => {
      setBusyContacts(true)
      try {
        await unlinkDealContact(id, contactId)
        toast.push({ title: 'Contact unlinked', tone: 'success' })
        reload()
        loadBrief()
      } catch (err) {
        toast.push({
          title: 'Could not unlink contact',
          description: err?.message || 'Please try again.',
          tone: 'error',
        })
      } finally {
        setBusyContacts(false)
      }
    },
    [id, unlinkDealContact, toast, reload, loadBrief],
  )

  useEffect(() => {
    let active = true
    setBriefing({ status: 'loading', data: null, error: null })
    getBrief(id)
      .then((data) => {
        if (!active) return
        setBriefing({ status: 'success', data, error: null })
      })
      .catch((err) => {
        if (!active) return
        setBriefing({ status: 'error', data: null, error: err })
      })
    return () => {
      active = false
    }
  }, [id, mode, getBrief])

  useEffect(() => {
    const onBriefUpdated = (event) => {
      if (event.detail?.dealId === id && event.detail?.brief) {
        setBriefing({ status: 'success', data: event.detail.brief, error: null })
      }
    }
    window.addEventListener('dealmind:brief-updated', onBriefUpdated)
    return () => window.removeEventListener('dealmind:brief-updated', onBriefUpdated)
  }, [id])

  useEffect(() => {
    setActiveTab('briefing')
  }, [id])

  const cite = useCallback((interactionId) => {
    setActiveTab('timeline')
    setHighlight({ id: interactionId, key: Date.now() })
    setTimeout(() => {
      document.getElementById(`int-${interactionId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 60)
  }, [])

  useEffect(() => {
    const citeId = location.state?.citeId
    if (!citeId || !deal) return
    const timer = setTimeout(() => {
      setActiveTab('timeline')
      setHighlight({ id: citeId, key: location.state?.citeKey ?? Date.now() })
      const nextState = { ...location.state }
      delete nextState.citeId
      delete nextState.citeKey
      navigate(`${location.pathname}${location.search}${location.hash}`, {
        replace: true,
        state: Object.keys(nextState).length ? nextState : null,
      })
    }, 120)
    return () => clearTimeout(timer)
  }, [location, navigate, deal])

  const ask = useCallback((text) => {
    if (!text) return
    setActiveTab('ask-panel')
    setQuestion({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text })
  }, [])

  const generate = useCallback(async () => {
    setBriefing((b) => ({ status: 'loading', data: b.data, error: null }))
    try {
      const data = await generateBriefing(id)
      setBriefing({ status: 'success', data, error: null })
      window.dispatchEvent(new CustomEvent('dealmind:brief-updated', { detail: { dealId: id, brief: data } }))
    } catch (err) {
      setBriefing((b) => ({ status: b.data ? 'success' : 'error', data: b.data, error: err }))
    }
  }, [id, generateBriefing])

  const onSaved = useCallback(
    (saved) => {
      reload()
      loadBrief()
      reloadDealDiff()
      if (saved?.id) {
        setTimeout(() => setHighlight({ id: saved.id, key: Date.now() }), 350)
      }
    },
    [reload, loadBrief, reloadDealDiff],
  )

  if (status === 'error' && error?.status === 404) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <div className="card">
          <EmptyState
            icon={Building2}
            title="Deal not found"
            description="This deal does not exist in the current workspace, or it has not been seeded yet."
            action={
              <Link to={path('/deals')} className="btn btn-primary">
                Back to deals
              </Link>
            }
          />
        </div>
      </div>
    )
  }

  if (status === 'loading' && !deal) {
    return (
      <div className="mx-auto max-w-[1440px] space-y-4">
        <Skeleton className="h-5 w-24" />
        <HeaderSkeleton />
        <div className="grid gap-4 xl:grid-cols-12">
          <div className="space-y-4 xl:col-span-8">
            <Skeleton className="h-64" />
            <Skeleton className="h-72" />
          </div>
          <Skeleton className="h-[460px] xl:col-span-4" />
        </div>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <div className="card">
          <ErrorState
            title="Could not load this deal"
            message={error?.message || 'The backend did not respond.'}
            onRetry={reload}
          />
        </div>
      </div>
    )
  }

  const interactions = deal.interactions ?? []
  const interactionMap = new Map(interactions.map((item) => [item.id, item]))
  const concerns = deal.concerns ?? []
  const objections = deal.objections ?? []
  const openObjections = objections.filter((o) => o.status === 'open').length
  const synced = interactions.filter((i) => i.memoryStatus === 'synced').length
  const notConfigured = interactions.filter((i) => i.memoryStatus === 'not_configured').length
  const externalTotal = interactions.length - notConfigured
  const health = deal.healthScore
  const healthKnown = typeof health === 'number'

  return (
    <div className="mx-auto max-w-[1440px] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={path('/deals')}
          className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink-3 transition-colors hover:text-ink"
        >
          <ArrowLeft className="size-4" />
          Deals
        </Link>
        {isDemo && <span className="sample-tag">Sample data</span>}
      </div>

      {/* header */}
      <header className="card overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-5 px-5 py-5 lg:px-6">
          <div className="flex min-w-0 items-start gap-3.5">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-line bg-raised font-display text-[15px] font-bold text-ink-2">
              {deal.company.slice(0, 2).toUpperCase()}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-[26px] leading-tight font-bold tracking-[-0.025em] text-ink">
                  {deal.company}
                </h1>
                <Badge tone={stageTone(deal.stage)}>{deal.stage}</Badge>
                <Badge tone={statusTone(deal.status)} dot>
                  {deal.status}
                </Badge>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-3">
                {deal.industry && deal.industry !== '—' && (
                  <span className="flex items-center gap-1.5">
                    <Building2 className="size-3.5" />
                    {deal.industry}
                  </span>
                )}
                {deal.location && deal.location !== '—' && (
                  <span className="flex items-center gap-1.5">
                    <MapPin className="size-3.5" />
                    {deal.location}
                  </span>
                )}
                {deal.employees && deal.employees !== '—' && (
                  <span className="flex items-center gap-1.5">
                    <Users className="size-3.5" />
                    {deal.employees}
                  </span>
                )}
                {deal.website && (
                  <span className="flex items-center gap-1.5">
                    <Globe className="size-3.5" />
                    {deal.website}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col items-start gap-2 sm:items-end">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="btn btn-ghost h-8 px-2.5 text-[12.5px]"
              >
                <Pencil className="size-3.5" aria-hidden="true" />
                Edit deal
              </button>
            </div>
            <div className="flex flex-col items-start gap-1 sm:items-end">
              <p className="eyebrow">Deal value</p>
              <p className="num font-display text-[26px] leading-none font-bold tracking-[-0.03em] text-ink">
                {formatCurrency(deal.value, deal.currency)}
              </p>
              <div className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-ink-3">
                <UserRound className="size-3.5" />
                {deal.owner}
              </div>
            </div>
          </div>
        </div>

        {deal.summary && (
          <p className="border-t border-line px-5 py-3 text-[13.5px] leading-relaxed text-ink-2 lg:px-6">
            {deal.summary}
          </p>
        )}

        <div className="grid grid-cols-2 items-center gap-x-5 gap-y-4 border-t border-line px-5 py-4 sm:grid-cols-3 lg:grid-cols-5 lg:px-6">
          <div className="flex items-center gap-3">
            <HealthRingGauge score={healthKnown ? health : null} size={58} />
            <div className="min-w-0">
              <p className="eyebrow">Health</p>
              <p className="mt-0.5 text-[13px] font-medium text-ink-2">
                {healthKnown ? (health >= 70 ? 'Healthy' : health >= 45 ? 'Watch' : 'At risk') : 'Unscored'}
              </p>
              <p className="text-[12px] text-ink-3">{healthKnown ? 'out of 100' : 'no score yet'}</p>
            </div>
          </div>
          <Stat
            label="Interactions"
            value={interactions.length}
            hint={
              externalTotal === 0 && notConfigured > 0
                ? 'Memory sync not configured'
                : `${synced} synced to memory`
            }
          />
          <Stat
            label="Open concerns"
            value={concerns.filter((c) => c.status === 'open').length}
            hint={`${concerns.length} tracked`}
            tone={concerns.some((c) => c.status === 'open') ? 'bad' : 'good'}
          />
          <Stat
            label="Open objections"
            value={openObjections}
            hint={`${objections.length} total`}
            tone={openObjections ? 'bad' : 'good'}
          />
          <Stat
            label="Last interaction"
            value={formatRelative(deal.lastInteractionAt)}
            hint={deal.lastInteractionAt ? formatDate(deal.lastInteractionAt) : 'None recorded'}
          />
        </div>
      </header>

      {/* section switcher tabs */}
      <nav
        role="tablist"
        aria-label="Deal sections"
        className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-line bg-surface p-1"
      >
        {[
          { id: 'briefing', label: 'Brief', icon: FileText },
          { id: 'timeline', label: 'Timeline', icon: MessageSquare },
          { id: 'ask-panel', label: 'Ask DealMind', icon: MessageSquare },
        ].map(({ id: tabId, label, icon: Icon }) => {
          const isActive = activeTab === tabId
          return (
            <button
              key={tabId}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={tabId}
              onClick={() => setActiveTab(tabId)}
              className={cx(
                'inline-flex h-9 flex-1 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors',
                isActive
                  ? 'bg-brand-soft text-brand-2 shadow-[inset_0_0_0_1px_var(--dm-brand-border)]'
                  : 'text-ink-2 hover:bg-hover hover:text-ink',
              )}
            >
              <Icon className={cx('size-3.5', isActive ? 'text-brand-2' : 'text-ink-3')} aria-hidden="true" />
              {label}
            </button>
          )
        })}
      </nav>

      {/* active section panel */}
      <div className="min-w-0">
        {activeTab === 'briefing' && (
          <div id="briefing" role="tabpanel" className="space-y-4">
            <BriefingPanel
              deal={{ ...deal, interactions }}
              interactions={interactions}
              briefing={briefing.data}
              diff={dealDiff}
              status={briefing.status}
              error={briefing.error}
              onGenerate={generate}
              onAsk={ask}
              onCite={cite}
            />

            <ContactsCard
              contacts={deal.contacts ?? []}
              unrecognizedSpeakers={deal.unrecognizedSpeakers ?? []}
              workspaceContacts={workspaceContacts ?? []}
              busy={busyContacts}
              onLink={handleLinkContact}
              onUnlink={handleUnlinkContact}
            />

            <CommitmentsCard
              commitments={deal.commitments ?? []}
              interactionMap={interactionMap}
              onCite={cite}
              onUpdateStatus={handleUpdateCommitment}
              busyId={busySignalId}
            />

            <div className="grid gap-4 md:grid-cols-2">
              <ConcernsCard
                concerns={concerns}
                interactionMap={interactionMap}
                onCite={cite}
                onUpdateStatus={handleUpdateConcern}
                busyId={busySignalId}
              />
              <ObjectionsCard
                objections={objections}
                interactionMap={interactionMap}
                onCite={cite}
                onUpdateStatus={handleUpdateObjection}
                busyId={busySignalId}
              />
            </div>
          </div>
        )}

        {activeTab === 'timeline' && (
          <div id="timeline" role="tabpanel" className="space-y-4">
            <Timeline
              dealId={deal.id}
              interactions={interactions}
              highlightId={highlight.id}
              highlightKey={highlight.key}
              onSaved={onSaved}
              onDismissHighlight={() => setHighlight({ id: null, key: 0 })}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[12.5px] text-ink-3">
              <span className="flex items-center gap-1.5">
                <CalendarClock className="size-3.5" />
                Created {formatDate(deal.createdAt)} · {interactions.length} interactions ·{' '}
                {formatCompact(deal.value, deal.currency)} value
              </span>
              <button
                type="button"
                onClick={() => document.querySelector('#timeline textarea')?.focus()}
                className="inline-flex items-center gap-1.5 font-medium text-brand-2 hover:underline"
              >
                <MessageSquarePlus className="size-3.5" />
                Log another interaction
              </button>
            </div>
          </div>
        )}

        {activeTab === 'ask-panel' && (
          <div id="ask-panel" role="tabpanel">
            <AskPanel
              dealId={deal.id}
              company={deal.company}
              interactions={interactions}
              interactionCount={interactions.length}
              suggestedQuestions={briefing.data?.suggestedQuestions ?? []}
              question={question}
              onQuestionHandled={() => setQuestion(null)}
              onCite={cite}
            />
          </div>
        )}
      </div>

      <p className="flex items-center gap-2 px-1 text-[12px] text-ink-3">
        <FileText className="size-3.5" aria-hidden="true" />
        Briefs and answers cite recorded Interactions. Confirm with the customer before external use.
      </p>

      <EditDealModal
        open={editOpen}
        deal={deal}
        onClose={() => setEditOpen(false)}
        onSave={handleSaveDeal}
      />
    </div>
  )
}
