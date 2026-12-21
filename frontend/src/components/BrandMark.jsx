import { cx } from '../lib/format'

export default function BrandMark({ size = 30, className = '' }) {
  return (
    <span
      data-testid="brand-mark"
      className={cx(
        'relative inline-flex shrink-0 items-center justify-center rounded-[9px] border border-line-2 bg-raised',
        className,
      )}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" width={size * 0.6} height={size * 0.6} fill="none">
        <path
          d="M6 18V6h5.1c4 0 6.4 2.3 6.4 6s-2.4 6-6.4 6H6Z"
          stroke="var(--dm-ink)"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path d="M20 6v12" stroke="var(--dm-mark-border)" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    </span>
  )
}
