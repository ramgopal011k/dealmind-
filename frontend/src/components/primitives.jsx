import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react'
import { AlertTriangle, Check, Info, Loader2, RotateCw, X } from 'lucide-react'
import { cx, initials } from '../lib/format'

/* ------------------------------------------------------------------ badge */

const TONES = {
  neutral: 'bg-raised text-ink-2 border-line-2',
  brand: 'bg-brand-soft text-brand-2 border-brand-border',
  good: 'bg-good-soft text-good-ink border-good-border',
  warn: 'bg-warn-soft text-warn-ink border-warn-border',
  bad: 'bg-bad-soft text-bad-ink border-bad-border',
}

export function Badge({ tone = 'neutral', children, dot = false, className = '' }) {
  const dotColor = {
    neutral: 'bg-ink-3',
    brand: 'bg-brand',
    good: 'bg-good',
    warn: 'bg-warn',
    bad: 'bg-bad',
  }[tone]
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[12px] font-medium whitespace-nowrap',
        TONES[tone] ?? TONES.neutral,
        className,
      )}
    >
      {dot && <span className={cx('size-1.5 rounded-full', dotColor)} />}
      {children}
    </span>
  )
}

/* ----------------------------------------------------------------- avatar */

export function Avatar({ name = '', size = 30, className = '' }) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-full border border-line-2 bg-raised font-semibold text-ink-2',
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.max(12, Math.round(size * 0.36)) }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  )
}

/* -------------------------------------------------------------- feedback */

export function Spinner({ className = '' }) {
  return <Loader2 className={cx('size-4 animate-spin', className)} aria-hidden="true" />
}

export function Skeleton({ className = '', style }) {
  return <div className={cx('skeleton', className)} style={style} aria-hidden="true" />
}

export function SkeletonRows({ rows = 4, className = '' }) {
  return (
    <div className={cx('space-y-3', className)} aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="size-9 rounded-lg" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3" style={{ width: `${55 + ((i * 13) % 30)}%` }} />
            <Skeleton className="h-2.5 w-1/4" />
          </div>
        </div>
      ))}
    </div>
  )
}

export function EmptyState({ icon: Icon = Info, title, description, action, className = '' }) {
  return (
    <div className={cx('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
      <div className="mb-3.5 flex size-11 items-center justify-center rounded-xl border border-line bg-raised">
        <Icon className="size-5 text-ink-3" />
      </div>
      <p className="font-display text-[15px] font-semibold text-ink">{title}</p>
      {description && <p className="mt-1.5 max-w-sm text-[13.5px] leading-relaxed text-ink-3">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function ErrorState({ title = 'Something went wrong', message, onRetry, className = '' }) {
  return (
    <div className={cx('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
      <div className="mb-3.5 flex size-11 items-center justify-center rounded-xl border border-bad-border bg-bad-soft">
        <AlertTriangle className="size-5 text-bad-ink" />
      </div>
      <p className="font-display text-[15px] font-semibold text-ink">{title}</p>
      {message && <p className="mt-1.5 max-w-sm text-[13.5px] leading-relaxed text-ink-3">{message}</p>}
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn btn-ghost mt-5">
          <RotateCw className="size-4" />
          Try again
        </button>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ toast */

const ToastContext = createContext(null)

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const timers = useRef(new Map())

  const dismiss = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id))
    const timer = timers.current.get(id)
    if (timer) {
      clearTimeout(timer)
      timers.current.delete(id)
    }
  }, [])

  const push = useCallback(
    ({ title, description, tone = 'info' }) => {
      const id = Math.random().toString(36).slice(2)
      setToasts((list) => [...list, { id, title, description, tone }])
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), 4200),
      )
    },
    [dismiss],
  )

  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  return (
    <ToastContext.Provider value={{ push, dismiss }}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-[80] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2.5">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className="popover pointer-events-auto flex items-start gap-3 px-4 py-3"
          >
            <span
              className={cx(
                'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full',
                t.tone === 'error' && 'bg-bad-soft text-bad-ink',
                t.tone === 'success' && 'bg-good-soft text-good-ink',
                t.tone === 'info' && 'bg-brand-soft text-brand-2',
              )}
            >
              {t.tone === 'error' ? (
                <AlertTriangle className="size-3.5" />
              ) : t.tone === 'success' ? (
                <Check className="size-3.5" />
              ) : (
                <Info className="size-3.5" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-semibold text-ink">{t.title}</p>
              {t.description && <p className="mt-0.5 text-[12.5px] leading-snug text-ink-2">{t.description}</p>}
            </div>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="rounded p-0.5 text-ink-3 transition-colors hover:bg-hover hover:text-ink"
              aria-label="Dismiss notification"
            >
              <X className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside ToastProvider')
  return ctx
}

/* ------------------------------------------------------------------ modal */

export function Modal({ open, onClose, title, description, children, footer, size = 'md' }) {
  const titleId = useId()
  const panelRef = useRef(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (e.key === 'Escape') onCloseRef.current?.()
      if (e.key === 'Tab' && panelRef.current) {
        const nodes = panelRef.current.querySelectorAll(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        )
        if (!nodes.length) return
        const list = Array.from(nodes).filter((n) => !n.disabled)
        const firstNode = list[0]
        const lastNode = list[list.length - 1]
        if (e.shiftKey && document.activeElement === firstNode) {
          e.preventDefault()
          lastNode.focus()
        } else if (!e.shiftKey && document.activeElement === lastNode) {
          e.preventDefault()
          firstNode.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const t = setTimeout(() => {
      const panel = panelRef.current
      if (!panel || panel.contains(document.activeElement)) return
      const el = panel.querySelector('input, select, textarea') ?? panel.querySelector('button')
      el?.focus()
    }, 40)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
      clearTimeout(t)
    }
  }, [open])

  if (!open) return null

  const width = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl' }[size]

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto p-4 sm:items-center sm:p-6">
      <div
        className="fixed inset-0 backdrop-blur-[3px]"
        style={{ backgroundColor: 'var(--dm-scrim)' }}
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cx('popover relative z-10 my-auto w-full rounded-2xl', width)}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div>
            <h2 id={titleId} className="font-display text-[17px] font-semibold tracking-[-0.015em] text-ink">
              {title}
            </h2>
            {description && <p className="mt-1 text-[13.5px] text-ink-3">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="-mr-1 rounded-lg p-1.5 text-ink-3 transition-colors hover:bg-hover hover:text-ink"
            aria-label="Close dialog"
          >
            <X className="size-4.5" />
          </button>
        </div>
        <div className="px-6 py-5">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2.5 border-t border-line px-6 py-4">{footer}</div>}
      </div>
    </div>
  )
}

/* ----------------------------------------------------------------- layout */

export function SectionCard({ title, subtitle, action, children, className = '', bodyClassName = '' }) {
  return (
    <section className={cx('card flex flex-col overflow-hidden', className)}>
      {(title || action) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="font-display text-[15px] font-semibold tracking-[-0.012em] text-ink">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[12.5px] text-ink-3">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={cx('flex-1', bodyClassName)}>{children}</div>
    </section>
  )
}

export function Field({ label, hint, children, htmlFor }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[13.5px] font-medium text-ink-2">
        {label}
      </label>
      {children}
      {hint && <p className="text-[12px] leading-snug text-ink-3">{hint}</p>}
    </div>
  )
}
