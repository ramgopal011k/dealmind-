import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { InteractionViewerProvider, Quote } from './Quote'

const INTERACTION = {
  id: 'INT-1042',
  type: 'call',
  date: '2026-12-12T10:30:00Z',
  title: 'Security review discovery call',
  author: 'Rhea Kapoor',
  duration: 38,
  content:
    'We walked through deployment architecture. Sandeep said we cannot begin legal review without the SOC 2 Type II report and latest pen-test summary. Next step is sharing the compliance pack by Thursday.',
}

describe('Customer Quote component and source Interaction viewer', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('renders verbatim Customer Quote in Newsreader serif with marker highlight, source type, and date', () => {
    render(
      <InteractionViewerProvider>
        <Quote
          quote="we cannot begin legal review without the SOC 2 Type II report"
          interaction={INTERACTION}
        />
      </InteractionViewerProvider>,
    )

    const button = screen.getByRole('button')
    expect(button).toHaveTextContent('we cannot begin legal review without the SOC 2 Type II report')
    expect(button).toHaveTextContent(/Call · 12 Dec/)

    const quoteText = screen.getByText(/we cannot begin legal review without the SOC 2 Type II report/)
    expect(quoteText.className).toContain('font-serif')
    expect(quoteText.className).toContain('bg-mark')
    expect(quoteText.className).toContain('text-mark-ink')
  })

  it('opens full original Interaction with exact substring persistently highlighted, scrolled into view, and closable via Escape or button', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const scrollSpy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

    render(
      <InteractionViewerProvider>
        <Quote
          quote="we cannot begin legal review without the SOC 2 Type II report"
          interaction={INTERACTION}
        />
      </InteractionViewerProvider>,
    )

    await user.click(screen.getByRole('button'))

    const dialog = screen.getByRole('dialog', { name: 'Source interaction' })
    expect(dialog).toBeInTheDocument()

    // Mobile-safe full-width/full-height panel classes
    const panel = dialog.querySelector('aside')
    expect(panel.className).toContain('w-full')
    expect(panel.className).toContain('h-dvh')

    // Full original interaction text is rendered
    expect(dialog).toHaveTextContent('We walked through deployment architecture.')
    expect(dialog).toHaveTextContent('Next step is sharing the compliance pack by Thursday.')

    // Exact quoted substring is highlighted
    const mark = dialog.querySelector('mark[data-highlighted="true"]')
    expect(mark).toBeInTheDocument()
    expect(mark).toHaveTextContent('we cannot begin legal review without the SOC 2 Type II report')
    expect(scrollSpy).toHaveBeenCalledWith(expect.objectContaining({ block: 'center' }))

    // Highlight MUST remain persistent (never auto-fade after 1.8s / 10s)
    await act(async () => {
      vi.advanceTimersByTime(10000)
    })
    expect(dialog.querySelector('mark[data-highlighted="true"]')).toBeInTheDocument()

    // Closes on Escape
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Source interaction' })).not.toBeInTheDocument()

    // Re-open and close via dismiss button
    await user.click(screen.getByRole('button'))
    expect(screen.getByRole('dialog', { name: 'Source interaction' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close source interaction' }))
    expect(screen.queryByRole('dialog', { name: 'Source interaction' })).not.toBeInTheDocument()
  })

  it('matches case-insensitively while preserving original casing in the source Interaction', async () => {
    const user = userEvent.setup()
    render(
      <InteractionViewerProvider>
        <Quote
          quote="SANDEEP SAID WE CANNOT BEGIN LEGAL REVIEW"
          interaction={INTERACTION}
        />
      </InteractionViewerProvider>,
    )

    await user.click(screen.getByRole('button'))
    const mark = screen.getByRole('dialog', { name: 'Source interaction' }).querySelector('mark[data-highlighted="true"]')
    expect(mark).toHaveTextContent('Sandeep said we cannot begin legal review')
  })

  it('shows speaker contactName only when explicitly provided and falls back to type and date otherwise', () => {
    const { rerender } = render(
      <InteractionViewerProvider>
        <Quote
          quote="Security review is blocked."
          interaction={INTERACTION}
          contactName="Priya Sharma"
        />
      </InteractionViewerProvider>,
    )

    expect(screen.getByRole('button')).toHaveTextContent(/Priya Sharma · Call · 12 Dec/)

    rerender(
      <InteractionViewerProvider>
        <Quote
          quote="Security review is blocked."
          interaction={INTERACTION}
        />
      </InteractionViewerProvider>,
    )

    const unattributed = screen.getByRole('button')
    expect(unattributed).not.toHaveTextContent('Priya Sharma')
    expect(unattributed).toHaveTextContent(/Call · 12 Dec/)
  })
})
