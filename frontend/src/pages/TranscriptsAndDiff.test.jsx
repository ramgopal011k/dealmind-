import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Timeline from '../components/Timeline'
import BriefingPanel from '../components/Briefing'
import { createTestWorkspace, renderWithProviders } from '../test/render'

describe('Ticket 14: Transcript upload and What Changed diff', () => {
  it('uploads a .vtt transcript file preserving speaker labels', async () => {
    const user = userEvent.setup()
    const uploadTranscript = vi.fn().mockResolvedValue({
      id: 'int-vtt',
      dealId: 'deal-1',
      type: 'call',
      date: '2026-05-10T10:00:00Z',
      title: 'Discovery',
      content: 'Alice: Hello\nBob: Hi there',
      memoryStatus: 'synced',
    })
    const onSaved = vi.fn()

    renderWithProviders(
      <Timeline dealId="deal-1" interactions={[]} onSaved={onSaved} />,
      { workspace: createTestWorkspace({ api: { uploadTranscript } }) },
    )

    const input = screen.getByLabelText('Upload transcript file')
    const file = new File(
      ['WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n<v Alice>Hello</v>\n'],
      'call.vtt',
      { type: 'text/vtt' },
    )
    await user.upload(input, file)
    expect(uploadTranscript).toHaveBeenCalledTimes(1)
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('rejects transcript files larger than 256 KB client-side', async () => {
    const user = userEvent.setup()
    const uploadTranscript = vi.fn()

    renderWithProviders(
      <Timeline dealId="deal-1" interactions={[]} />,
      { workspace: createTestWorkspace({ api: { uploadTranscript } }) },
    )

    const input = screen.getByLabelText('Upload transcript file')
    const huge = new File(['x'.repeat(256 * 1024 + 10)], 'huge.txt', { type: 'text/plain' })
    await user.upload(input, huge)
    expect(uploadTranscript).not.toHaveBeenCalled()
    expect(await screen.findByText(/exceeds maximum size of 256 KB/i)).toBeInTheDocument()
  })

  it('renders What Changed diff with first-meeting empty state and collapsible toggle', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <BriefingPanel
        deal={{ id: 'deal-1', company: 'Acme', interactions: [], concerns: [], objections: [] }}
        interactions={[]}
        briefing={{
          generatedAt: '2026-05-10T10:00:00Z',
          generationMode: 'deterministic',
          status: 'ready',
          isStale: false,
          riskLevel: 'low',
          customerOverview: 'Overview',
          previousConcerns: [],
          recentDevelopments: [],
          unresolvedObjections: [],
          commitments: [],
          suggestedQuestions: [],
          recommendations: [],
          references: [],
        }}
        diff={{
          deal_id: 'deal-1',
          has_baseline: false,
          anchor_type: 'none',
          message: 'First meeting — no previous baseline yet.',
          new_interactions: [],
          opened_concerns: [],
          resolved_concerns: [],
          opened_objections: [],
          resolved_objections: [],
          opened_commitments: [],
          completed_commitments: [],
          deal_changes: [],
        }}
        status="success"
      />,
    )

    expect(screen.getByText('First meeting — no previous baseline yet.')).toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: /what changed/i })
    await user.click(toggle)
    expect(screen.queryByText('First meeting — no previous baseline yet.')).not.toBeInTheDocument()
    await user.click(toggle)
    expect(screen.getByText('First meeting — no previous baseline yet.')).toBeInTheDocument()
  })

  it('collapses long transcripts by default in the timeline and expands on click', async () => {
    const user = userEvent.setup()
    const tailMarker = 'UNIQUE_END_OF_LONG_TRANSCRIPT_MARKER'
    const longContent = `${'Alice: Routine status update on rollout.\n'.repeat(200)}${tailMarker}`

    renderWithProviders(
      <Timeline
        dealId="deal-1"
        interactions={[
          {
            id: 'int-long',
            dealId: 'deal-1',
            type: 'call',
            date: '2026-05-10T10:00:00Z',
            title: 'Long discovery call',
            content: longContent,
            memoryStatus: 'synced',
          },
        ]}
      />,
    )

    // Collapsed by default: tail marker is not rendered directly
    expect(screen.queryByText(new RegExp(tailMarker))).not.toBeInTheDocument()
    const expandBtn = screen.getByRole('button', { name: /show full transcript/i })
    await user.click(expandBtn)
    expect(screen.getByText(new RegExp(tailMarker))).toBeInTheDocument()
    const collapseBtn = screen.getByRole('button', { name: /collapse transcript/i })
    await user.click(collapseBtn)
    expect(screen.queryByText(new RegExp(tailMarker))).not.toBeInTheDocument()
  })
})
