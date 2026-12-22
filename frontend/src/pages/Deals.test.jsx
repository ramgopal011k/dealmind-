import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import Deals from './Deals'
import { createTestWorkspace, renderWithProviders } from '../test/render'

const SAMPLE_DEALS = [
  { id: 'd1', company: 'Alpha Corp', value: 1200000, stage: 'Discovery', status: 'New', owner: 'Asha', industry: 'SaaS', interactionCount: 1, lastInteractionAt: '2026-12-10T10:00:00Z' },
  { id: 'd2', company: 'Beta Systems', value: 2400000, stage: 'Qualification', status: 'On Track', owner: 'Rohan', industry: 'Fintech', interactionCount: 2, lastInteractionAt: '2026-12-11T10:00:00Z' },
  { id: 'd3', company: 'Gamma Labs', value: 3600000, stage: 'Proposal', status: 'At Risk', owner: 'Meera', industry: 'Health', interactionCount: 3, lastInteractionAt: '2026-12-12T10:00:00Z' },
  { id: 'd4', company: 'Delta Retail', value: 4800000, stage: 'Negotiation', status: 'On Track', owner: 'Kiran', industry: 'Retail', interactionCount: 4, lastInteractionAt: '2026-12-13T10:00:00Z' },
  { id: 'd5', company: 'Epsilon Cloud', value: 6000000, stage: 'Closed Won', status: 'Won', owner: 'Asha', industry: 'Cloud', interactionCount: 5, lastInteractionAt: '2026-12-14T10:00:00Z' },
  { id: 'd6', company: 'Zeta Logistics', value: 1800000, stage: 'Closed Lost', status: 'Lost', owner: 'Rohan', industry: 'Logistics', interactionCount: 2, lastInteractionAt: '2026-12-09T10:00:00Z' },
]

describe('Deals stage filters', () => {
  it('renders all 7 stage filter chips and filters Qualification and Closed Lost accurately', async () => {
    const user = userEvent.setup()
    const workspace = createTestWorkspace({
      api: {
        getDeals: async () => SAMPLE_DEALS,
      },
    })

    renderWithProviders(<Deals />, { route: '/deals', workspace })

    expect(await screen.findAllByText('Alpha Corp')).toHaveLength(2)

    const expectedStages = [
      'All',
      'Discovery',
      'Qualification',
      'Proposal',
      'Negotiation',
      'Closed Won',
      'Closed Lost',
    ]

    for (const stage of expectedStages) {
      expect(screen.getByRole('button', { name: stage })).toBeInTheDocument()
    }

    await user.click(screen.getByRole('button', { name: 'Qualification' }))
    expect(screen.getAllByText('Beta Systems').length).toBeGreaterThan(0)
    expect(screen.queryByText('Alpha Corp')).not.toBeInTheDocument()
    expect(screen.queryByText('Zeta Logistics')).not.toBeInTheDocument()
    expect(screen.getByText(/1 of 6 deals/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Closed Lost' }))
    expect(screen.getAllByText('Zeta Logistics').length).toBeGreaterThan(0)
    expect(screen.queryByText('Beta Systems')).not.toBeInTheDocument()
    expect(screen.getByText(/1 of 6 deals/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'All' }))
    expect(screen.getByText(/6 of 6 deals/i)).toBeInTheDocument()
  })
})
