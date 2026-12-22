import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import AgentDrawer from './AgentDrawer'
import { createTestWorkspace, renderWithProviders } from '../test/render'

const DEALS = [
  {
    id: 'deal-a',
    company: 'Acme Corp',
    value: 2500000,
    currency: 'INR',
    stage: 'Proposal',
    status: 'At Risk',
    owner: 'Rhea',
  },
  {
    id: 'deal-b',
    company: 'Northwind',
    value: 1800000,
    currency: 'INR',
    stage: 'Discovery',
    status: 'On Track',
    owner: 'Arjun',
  },
]

const DETAILS = {
  'deal-a': {
    ...DEALS[0],
    interactions: [
      {
        id: 'int-a1',
        dealId: 'deal-a',
        type: 'call',
        date: '2026-12-10T10:00:00Z',
        title: 'Security review',
        content: 'Buyer requires SOC 2 Type II before legal review.',
        memoryStatus: 'synced',
      },
    ],
    concerns: [],
    objections: [],
  },
  'deal-b': {
    ...DEALS[1],
    interactions: [
      {
        id: 'int-b1',
        dealId: 'deal-b',
        type: 'note',
        date: '2026-12-11T10:00:00Z',
        title: 'Discovery',
        content: 'Aligned on Q1 timeline.',
        memoryStatus: 'synced',
      },
    ],
    concerns: [],
    objections: [],
  },
}

const makeBrief = (overrides = {}) => ({
  generatedAt: '2026-12-12T10:00:00Z',
  generationMode: 'ai',
  status: 'ready',
  isStale: false,
  riskLevel: 'high',
  headline: 'Saved Acme Brief',
  customerOverview: 'Acme requires SOC 2 Type II before legal review.',
  previousConcerns: [],
  recentDevelopments: [],
  unresolvedObjections: [],
  suggestedQuestions: [],
  recommendations: [],
  references: [
    {
      interactionId: 'int-a1',
      quote: 'Buyer requires SOC 2 Type II before legal review.',
      date: '2026-12-10T10:00:00Z',
      type: 'call',
    },
  ],
  ...overrides,
})

describe('AgentDrawer shared Brief tab', () => {
  it('labels the tab Brief, reads from getBrief without calling generateBriefing, and shows the same saved brief', async () => {
    const user = userEvent.setup()
    const getBrief = vi.fn(async (id) =>
      id === 'deal-a'
        ? makeBrief()
        : makeBrief({
            headline: 'Saved Northwind Brief',
            customerOverview: 'Aligned on Q1 timeline.',
            references: [],
          }),
    )
    const generateBriefing = vi.fn()
    const workspace = createTestWorkspace({
      api: {
        getDeals: async () => DEALS,
        getDeal: async (id) => DETAILS[id],
        getBrief,
        generateBriefing,
      },
    })

    renderWithProviders(
      <AgentDrawer open request={{ tab: 'briefing', dealId: 'deal-a', key: 1 }} onClose={() => {}} />,
      { workspace },
    )

    expect(await screen.findByRole('tab', { name: 'Brief' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Meeting Briefing' })).not.toBeInTheDocument()
    expect(await screen.findByText('Saved Acme Brief')).toBeInTheDocument()
    expect(getBrief).toHaveBeenCalledWith('deal-a')
    expect(generateBriefing).not.toHaveBeenCalled()

    // Switch deals in the picker — reads fresh from getBrief instead of a separate cache map
    await user.selectOptions(screen.getByLabelText('Select deal'), 'deal-b')
    expect(await screen.findByText('Saved Northwind Brief')).toBeInTheDocument()
    expect(getBrief).toHaveBeenCalledWith('deal-b')
    expect(generateBriefing).not.toHaveBeenCalled()
  })

  it.each([
    {
      name: 'Updating…',
      brief: makeBrief({ status: 'updating', generationMode: 'deterministic' }),
      badges: ['Updating…', 'Deterministic fallback'],
    },
    {
      name: 'Stale',
      brief: makeBrief({ status: 'stale', isStale: true }),
      badges: ['Stale'],
    },
    {
      name: 'Deterministic fallback',
      brief: makeBrief({ status: 'ready', generationMode: 'deterministic' }),
      badges: ['Deterministic fallback'],
    },
  ])('keeps saved Brief visible alongside $name status badge', async ({ brief, badges }) => {
    const workspace = createTestWorkspace({
      api: {
        getDeals: async () => DEALS,
        getDeal: async (id) => DETAILS[id],
        getBrief: async () => brief,
      },
    })

    renderWithProviders(
      <AgentDrawer open request={{ tab: 'briefing', dealId: 'deal-a', key: 2 }} onClose={() => {}} />,
      { workspace },
    )

    expect(await screen.findByText('Saved Acme Brief')).toBeInTheDocument()
    for (const label of badges) {
      expect(screen.getByText(label)).toBeInTheDocument()
    }
  })

  it('calls generateBriefing only on explicit Refresh click and keeps brief visible while refreshing', async () => {
    const user = userEvent.setup()
    let resolveRefresh
    const generateBriefing = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve
        }),
    )
    const workspace = createTestWorkspace({
      api: {
        getDeals: async () => DEALS,
        getDeal: async (id) => DETAILS[id],
        getBrief: async () => makeBrief(),
        generateBriefing,
      },
    })

    renderWithProviders(
      <AgentDrawer open request={{ tab: 'briefing', dealId: 'deal-a', key: 3 }} onClose={() => {}} />,
      { workspace },
    )

    expect(await screen.findByText('Saved Acme Brief')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(generateBriefing).toHaveBeenCalledWith('deal-a')

    // Saved Brief remains visible with Updating… indicator while refresh is in flight
    expect(screen.getByText('Saved Acme Brief')).toBeInTheDocument()
    expect(screen.getByText('Updating…')).toBeInTheDocument()

    resolveRefresh(makeBrief({ headline: 'Refreshed Acme Brief', status: 'ready', generationMode: 'ai' }))
    await waitFor(() => {
      expect(screen.getByText('Refreshed Acme Brief')).toBeInTheDocument()
    })
  })
})
