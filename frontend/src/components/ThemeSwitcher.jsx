import { useEffect, useRef, useState } from 'react'
import { Check, Palette } from 'lucide-react'
import { cx } from '../lib/format'
import { useTheme } from '../lib/useTheme'

function SwatchDots({ swatches = [], size = 'sm' }) {
  const cls = size === 'sm' ? 'size-2.5' : 'size-3.5'
  return (
    <span className="inline-flex items-center -space-x-1" aria-hidden="true">
      {swatches.map((hex, i) => (
        <span
          key={`${hex}-${i}`}
          className={cx(cls, 'rounded-full ring-1 ring-black/25')}
          style={{ backgroundColor: hex }}
        />
      ))}
    </span>
  )
}

export function ThemeDropdown({ align = 'right', label = false, className = '' }) {
  const { theme, themeId, setTheme, themes } = useTheme()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    const onClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className={cx('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Change theme (current: ${theme.name})`}
        aria-expanded={open}
        aria-haspopup="menu"
        className="inline-flex h-9 items-center gap-2 rounded-lg border border-transparent px-2.5 text-[13px] font-medium text-ink-2 transition-colors hover:border-line hover:bg-hover hover:text-ink"
      >
        <Palette className="size-4 text-ink-3" aria-hidden="true" />
        {label ? <span>{theme.name}</span> : <SwatchDots swatches={theme.swatches.slice(2)} size="sm" />}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Color themes"
          className={cx(
            'popover animate-fade-up absolute z-50 mt-2 w-64 overflow-hidden p-1.5',
            align === 'left' ? 'left-0' : 'right-0',
          )}
        >
          <div className="px-2.5 py-2">
            <p className="eyebrow">Appearance</p>
          </div>
          {themes.map((item) => {
            const active = item.id === themeId
            return (
              <button
                key={item.id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  setTheme(item.id)
                  setOpen(false)
                }}
                className={cx(
                  'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors',
                  active ? 'bg-active text-ink' : 'text-ink-2 hover:bg-hover hover:text-ink',
                )}
              >
                <SwatchDots swatches={item.swatches} size="md" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-medium text-ink">{item.name}</span>
                  <span className="block text-[11.5px] text-ink-3 capitalize">{item.mode} theme</span>
                </span>
                {active && <Check className="size-4 text-brand-2" aria-hidden="true" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function ThemeCards() {
  const { themeId, setTheme, themes } = useTheme()
  return (
    <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Workspace theme">
      {themes.map((item) => {
        const active = item.id === themeId
        const [canvas, panel, primary, secondary] = item.swatches
        return (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setTheme(item.id)}
            className={cx(
              'group flex flex-col gap-3 rounded-xl border p-3.5 text-left transition-all',
              active
                ? 'border-brand-border bg-brand-soft shadow-[0_0_0_1px_var(--dm-brand-border)]'
                : 'border-line bg-inset hover:border-line-2 hover:bg-hover',
            )}
          >
            <div
              className="flex h-16 items-end gap-2 overflow-hidden rounded-lg border p-2.5"
              style={{
                backgroundColor: canvas,
                borderColor: item.mode === 'light' ? '#d8e0ec' : 'rgba(255,255,255,0.1)',
              }}
              aria-hidden="true"
            >
              <div
                className="flex h-full flex-1 flex-col justify-between rounded-md p-2"
                style={{ backgroundColor: panel }}
              >
                <div className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full" style={{ backgroundColor: primary }} />
                  <span className="size-2 rounded-full" style={{ backgroundColor: secondary }} />
                  <span
                    className="h-1.5 w-10 rounded-full opacity-40"
                    style={{ backgroundColor: item.mode === 'light' ? '#0f172a' : '#f8fafc' }}
                  />
                </div>
                <div className="flex items-end gap-1">
                  <span className="h-2.5 w-4 rounded-xs" style={{ backgroundColor: primary, opacity: 0.75 }} />
                  <span className="h-4 w-4 rounded-xs" style={{ backgroundColor: primary }} />
                  <span className="h-3 w-4 rounded-xs" style={{ backgroundColor: secondary, opacity: 0.85 }} />
                  <span className="h-5 w-4 rounded-xs" style={{ backgroundColor: secondary }} />
                </div>
              </div>
            </div>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-display text-[14.5px] font-semibold text-ink">{item.name}</p>
                <p className="mt-0.5 text-[12.5px] leading-snug text-ink-3">{item.description}</p>
              </div>
              <span
                className={cx(
                  'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                  active
                    ? 'border-brand bg-brand text-on-brand'
                    : 'border-line-2 bg-panel text-transparent',
                )}
              >
                <Check className="size-3" aria-hidden="true" />
              </span>
            </div>
          </button>
        )
      })}
    </div>
  )
}
