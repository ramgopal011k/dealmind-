import { Link2 } from 'lucide-react'
import { cx, shortRef } from '../lib/format'

/**
 * Citation chip pointing at an interaction on the timeline. Clicking it
 * highlights and scrolls to that interaction.
 */
export function CiteChip({ id, onClick, className = '', label }) {
  if (!id) return null
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onClick?.(id)
      }}
      title={`Jump to interaction ${id}`}
      className={cx(
        'inline-flex items-center gap-1 rounded-md border border-line-2 bg-raised px-2 py-0.5 font-mono text-[11.5px] font-medium tracking-tight text-ink-2 transition-colors hover:border-brand-border hover:bg-brand-soft hover:text-brand-2',
        className,
      )}
    >
      <Link2 className="size-3" />
      {label ?? shortRef(id)}
    </button>
  )
}
