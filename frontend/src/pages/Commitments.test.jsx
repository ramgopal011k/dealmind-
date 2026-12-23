import { describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Today, { rankOpenDeals } from './Today'
import Settings from './Settings'
import DealDetail from './DealDetail'
import { createTestWorkspace, renderWithProviders, Route } from '../test/render'

describe('Ticket 13: Commitments and Today tiers', () => {
  it('ranks overdue ours in blocker tier 1 and overdue theirs in waiting tier 2', () => {
    const nowIso = new Date().toISOString()
    const deals = [
      {
        id: 'd-risk',
        company: 'RiskCo',
        value: 500000,
        stage: 'Negotiation',
        status: 'At Risk',
        riskLevel: 'High',
        openObjections: 0,
        overdueOursCommitments: 0,
        overdueTheirsCommitments: 0,
        lastInteractionAt: nowIso,
      },
      {
        id: 'd-theirs',
        company: 'WaitingCo',
        value: 200000,
        stage: 'Proposal',
        status: 'On Track',
        riskLevel: 'Low',
        openObjections: 0,
        overdueOursCommitments: 0,
        overdueTheirsCommitments: 1,
        nextOverdueTheirsLabel: 'Customer will share legal redlines',
        lastInteractionAt: nowIso,
      },
      {
        id: 'd-ours',
        company: 'BlockerCo',
        value: 100000,
        stage: 'Discovery',
        status: 'On Track',
        riskLevel: 'Low',
        openObjections: 0,
        overdueOursCommitments: 1,
        overdueTheirsCommitments: 0,
        nextOverdueOursLabel: 'I will send security pack',
        lastInteractionAt: nowIso,
      },
    ]

    const ranked = rankOpenDeals(deals, [])
    expect(ranked.map((r) => r.deal.company)).toEqual(['BlockerCo', 'WaitingCo', 'RiskCo'])
    expect(ranked[0].tier).toBe(1)
    expect(ranked[0].reason).toContain('Overdue (ours): I will send security pack')
    expect(ranked[1].tier).toBe(2)
    expect(ranked[1].reason).toContain('Waiting (theirs): Customer will share legal redlines')
    expect(ranked[2].tier).toBe(3)
  })

  it('exposes editable workspace timezone in Settings for owner/manager and read-only for rep', async () => {
    const updateWorkspaceTimezone = vi.fn().mockResolvedValue({ workspace_timezone: 'Asia/Kolkata' })
    const user = userEvent.setup()

    const { unmount } = renderWithProviders(<Settings />, {
      workspace: createTestWorkspace({
        isDemo: false,
        account: {
          workspace_name: 'Acme WS',
          workspace_timezone: 'UTC',
          full_name: 'Owner User',
          email: 'owner@acme.example',
          role: 'owner',
        },
        api: { updateWorkspaceTimezone },
      }),
    })

    const select = screen.getByLabelText('Workspace timezone')
    await user.selectOptions(select, 'Asia/Kolkata')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(updateWorkspaceTimezone).toHaveBeenCalledWith('Asia/Kolkata')
    unmount()

    renderWithProviders(<Settings />, {
      workspace: createTestWorkspace({
        isDemo: false,
        account: {
          workspace_name: 'Acme WS',
          workspace_timezone: 'Asia/Kolkata',
          full_name: 'Rep User',
          email: 'rep@acme.example',
          role: 'rep',
        },
        api: { updateWorkspaceTimezone },
      }),
    })
    expect(screen.queryByRole('combobox', { name: 'Workspace timezone' })).not.toBeInTheDocument()
    expect(screen.getByText('Asia/Kolkata')).toBeInTheDocument()
  })

  it('prompts for timezone during onboarding when workspace has zero deals', async () => {
    renderWithProviders(<Today />, {
      workspace: createTestWorkspace({
        api: {
          getDashboard: vi.fn().mockResolvedValue({ deals: [], priorityDeals: [], interactions: [], pipeline: [], metrics: {} }),
          createDeal: vi.fn(),
          addInteraction: vi.fn(),
          updateWorkspaceTimezone: vi.fn(),
        },
      }),
    })
    expect(await screen.findByLabelText('Workspace timezone')).toBeInTheDocument()
  })

  it('allows marking a commitment done or dismissed on DealDetail', async () => {
    const user = userEvent.setup()
    const updateCommitment = vi.fn().mockImplementation(async (_dealId, commitmentId, payload) => ({
      id: commitmentId,
      ...payload,
    }))
    const deal = {
      id: 'deal-1',
      company: 'Acme Corp',
      value: 150000,
      currency: 'INR',
      stage: 'Proposal',
      status: 'On Track',
      recordedStatus: 'On Track',
      owner: 'Rhea',
      riskLevel: 'Low',
      openConcerns: 0,
      openObjections: 0,
      openCommitments: 1,
      interactions: [
        {
          id: 'int-1',
          dealId: 'deal-1',
          type: 'call',
          date: '2026-05-10T10:00:00Z',
          title: 'Call',
          content: 'I will send the security pack by 2026-05-12.',
          memoryStatus: 'synced',
        },
      ],
      concerns: [],
      objections: [],
      contacts: [],
      unrecognizedSpeakers: [],
      commitments: [
        {
          id: 'com-1',
          dealId: 'deal-1',
          direction: 'ours',
          status: 'open',
          label: 'I will send the security pack by 2026-05-12',
          detail: 'I will send the security pack by 2026-05-12.',
          quote: 'I will send the security pack by 2026-05-12',
          dueDate: '2026-05-12',
          sourceInteractionId: 'int-1',
        },
      ],
    }

    renderWithProviders(null, {
      route: '/deals/deal-1',
      routes: <Route path="/deals/:id" element={<DealDetail />} />,
      workspace: createTestWorkspace({
        api: {
          getDeal: vi.fn().mockResolvedValue(deal),
          getBrief: vi.fn().mockResolvedValue(null),
          getContacts: vi.fn().mockResolvedValue([]),
          updateCommitment,
        },
      }),
    })

    const section = await screen.findByRole('region', { name: 'Commitments' })
    expect(within(section).getByText('Ours')).toBeInTheDocument()
    await user.click(within(section).getByRole('button', { name: 'Mark done' }))
    expect(updateCommitment).toHaveBeenCalledWith('deal-1', 'com-1', { status: 'done' })
    expect(await within(section).findByText('done')).toBeInTheDocument()
  })
})
