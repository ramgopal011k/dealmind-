import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import ExportBriefModal from './ExportBriefModal'
import { renderWithProviders } from '../test/render'

const DEAL = {
  id: 'deal-acme',
  company: 'Acme Technologies',
  stage: 'Proposal',
  status: 'At Risk',
  riskLevel: 'High',
  owner: 'Rhea Kapoor',
  summary: 'Internal secret summary.',
  contacts: [{ id: 'c1', name: 'Priya Nair' }],
  interactions: [
    {
      id: 'int-1',
      type: 'meeting',
      date: '2026-12-10T10:00:00Z',
      title: 'Security review',
      content: 'Priya Nair: Customer data must stay in India.\nRhea Kapoor: Do not promise custom SLA.',
    },
    {
      id: 'int-2',
      type: 'note',
      date: '2026-12-11T10:00:00Z',
      title: 'Internal note',
      content: 'Internal note: pricing margin is tight.',
    },
  ],
  concerns: [{ id: 'con-1', label: 'Budget freeze', status: 'open' }],
  objections: [
    {
      id: 'obj-1',
      label: 'Data residency required',
      status: 'open',
      severity: 'high',
      quote: 'Customer data must stay in India.',
      sourceInteractionIds: ['int-1'],
    },
  ],
}

const BRIEF = {
  headline: 'Security review blocking procurement.',
  riskLevel: 'high',
  unresolvedObjections: DEAL.objections,
  previousConcerns: DEAL.concerns,
  references: [{ interactionId: 'int-1', quote: 'Customer data must stay in India.' }],
}

describe('ExportBriefModal', () => {
  it('shows warning label, keeps optional sections unchecked by default, and updates preview on toggle', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <ExportBriefModal open deal={DEAL} brief={BRIEF} onClose={() => {}} />,
    )

    expect(screen.getByText('Internal - check before sharing with a customer')).toBeInTheDocument()

    const internalNotesBox = screen.getByLabelText('Internal notes')
    const riskLevelsBox = screen.getByLabelText('Risk levels')
    const concernsBox = screen.getByLabelText('Concerns')
    const transcriptsBox = screen.getByLabelText('Full transcripts')

    expect(internalNotesBox).not.toBeChecked()
    expect(riskLevelsBox).not.toBeChecked()
    expect(concernsBox).not.toBeChecked()
    expect(transcriptsBox).not.toBeChecked()

    const preview = screen.getByLabelText('Export preview')
    expect(preview.value).toContain('Data residency required')
    expect(preview.value).toContain('Customer data must stay in India.')
    expect(preview.value).not.toContain('Internal secret summary.')
    expect(preview.value).not.toContain('Budget freeze')
    expect(preview.value).not.toContain('pricing margin is tight')

    await user.click(internalNotesBox)
    expect(preview.value).toContain('Internal secret summary.')

    await user.click(concernsBox)
    expect(preview.value).toContain('Budget freeze')

    await user.click(riskLevelsBox)
    expect(preview.value).toContain('Risk level: High')
  })

  it('supports copying formatted text and printing Paper PDF', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {})

    renderWithProviders(
      <ExportBriefModal open deal={DEAL} brief={BRIEF} onClose={() => {}} />,
    )

    await user.click(screen.getByRole('button', { name: /Copy for WhatsApp/i }))
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText.mock.calls[0][0]).toContain('Acme Technologies')

    await user.click(screen.getByRole('tab', { name: /Slack/i }))
    await user.click(screen.getByRole('button', { name: /Copy for Slack/i }))
    expect(writeText).toHaveBeenCalledTimes(2)

    await user.click(screen.getByRole('tab', { name: /Paper PDF/i }))
    await user.click(screen.getByRole('button', { name: /Print \/ Save PDF/i }))
    expect(printSpy).toHaveBeenCalledTimes(1)

    printSpy.mockRestore()
  })
})
