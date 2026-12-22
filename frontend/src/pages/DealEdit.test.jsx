import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import DealDetail from './DealDetail'
import { createTestWorkspace, renderWithProviders } from '../test/render'

const INITIAL_DEAL = {
  id: 'deal-1',
  company: 'Acme Technologies',
  value: 1500000,
  currency: 'INR',
  stage: 'Proposal',
  status: 'At Risk',
  recordedStatus: 'On Track',
  owner: 'Rhea Kapoor',
  industry: 'Enterprise SaaS',
  location: 'Bengaluru, IN',
  employees: '480 employees',
  website: 'acmetech.in',
  summary: 'Security review pending.',
  healthScore: 42,
  createdAt: '2026-11-01T10:00:00Z',
  lastInteractionAt: '2026-12-10T10:00:00Z',
  interactions: [
    {
      id: 'int-1',
      dealId: 'deal-1',
      type: 'call',
      date: '2026-12-10T10:00:00Z',
      title: 'Security review call',
      content: 'The buyer raised concerns about data residency. The security review is blocked.',
      memoryStatus: 'synced',
    },
  ],
  concerns: [
    {
      id: 'con-1',
      label: 'Data residency concern',
      detail: 'Customer asked where data is stored.',
      quote: 'The buyer raised concerns about data residency',
      category: 'compliance',
      severity: 'medium',
      status: 'open',
      raisedAt: '2026-12-10T10:00:00Z',
      sourceInteractionIds: ['int-1'],
    },
  ],
  objections: [
    {
      id: 'obj-1',
      label: 'Security review blocked',
      detail: 'Waiting on SOC 2 summary.',
      quote: 'The security review is blocked',
      severity: 'high',
      status: 'open',
      raisedAt: '2026-12-10T10:00:00Z',
      owner: 'Rhea Kapoor',
      sourceInteractionIds: ['int-1'],
    },
  ],
}

describe('DealDetail editing and signal resolution', () => {
  it('opens Edit deal modal and submits partial updates via updateDeal', async () => {
    const user = userEvent.setup()
    const updateDeal = vi.fn(async (id, payload) => ({
      ...INITIAL_DEAL,
      id,
      company: payload.company_name,
      value: payload.deal_value,
      stage: payload.stage,
      status: payload.status,
      recordedStatus: payload.status,
      industry: payload.industry,
      location: payload.location,
      employees: payload.employees,
      website: payload.website,
      summary: payload.summary,
      healthScore: payload.health_score,
    }))

    const workspace = createTestWorkspace({
      api: {
        getDeal: async () => INITIAL_DEAL,
        updateDeal,
      },
    })

    renderWithProviders(null, {
      route: '/deals/deal-1',
      workspace,
      routes: <Route path="/deals/:id" element={<DealDetail />} />,
    })

    expect(await screen.findByRole('heading', { name: 'Acme Technologies' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /edit deal/i }))
    const dialog = screen.getByRole('dialog', { name: /edit deal/i })

    const companyInput = within(dialog).getByLabelText(/company/i)
    await user.clear(companyInput)
    await user.type(companyInput, 'Acme Global')

    const valueInput = within(dialog).getByLabelText(/deal value/i)
    await user.clear(valueInput)
    await user.type(valueInput, '2200000')

    await user.selectOptions(within(dialog).getByLabelText(/stage/i), 'Negotiation')
    await user.selectOptions(within(dialog).getByLabelText(/status/i), 'On Track')

    const healthInput = within(dialog).getByLabelText(/health score/i)
    await user.clear(healthInput)
    await user.type(healthInput, '76')

    const summaryInput = within(dialog).getByLabelText(/summary/i)
    await user.clear(summaryInput)
    await user.type(summaryInput, 'SOC 2 pack delivered; commercials next.')

    await user.click(within(dialog).getByRole('button', { name: /save changes/i }))

    await waitFor(() => {
      expect(updateDeal).toHaveBeenCalledWith(
        'deal-1',
        expect.objectContaining({
          company_name: 'Acme Global',
          deal_value: 2200000,
          stage: 'Negotiation',
          status: 'On Track',
          health_score: 76,
          summary: 'SOC 2 pack delivered; commercials next.',
        }),
      )
    })

    expect(await screen.findByRole('heading', { name: 'Acme Global' })).toBeInTheDocument()
    expect(screen.getByText('SOC 2 pack delivered; commercials next.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: /edit deal/i })).not.toBeInTheDocument()
  })

  it('focuses the company field when opening the Edit deal dialog', async () => {
    const user = userEvent.setup()
    const workspace = createTestWorkspace({
      api: {
        getDeal: async () => INITIAL_DEAL,
      },
    })

    renderWithProviders(null, {
      route: '/deals/deal-1',
      workspace,
      routes: <Route path="/deals/:id" element={<DealDetail />} />,
    })

    expect(await screen.findByRole('heading', { name: 'Acme Technologies' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /edit deal/i }))
    const dialog = screen.getByRole('dialog', { name: /edit deal/i })
    const companyInput = within(dialog).getByLabelText(/company/i)

    await waitFor(() => {
      expect(companyInput).toHaveFocus()
    })
  })

  it('resolves, dismisses, and reopens concerns and objections via API', async () => {
    const user = userEvent.setup()
    const updateConcern = vi.fn(async (_dealId, concernId, payload) => ({
      ...INITIAL_DEAL.concerns[0],
      id: concernId,
      status: payload.status,
    }))
    const updateObjection = vi.fn(async (_dealId, objectionId, payload) => ({
      ...INITIAL_DEAL.objections[0],
      id: objectionId,
      status: payload.status,
    }))

    const workspace = createTestWorkspace({
      api: {
        getDeal: async () => INITIAL_DEAL,
        updateConcern,
        updateObjection,
      },
    })

    renderWithProviders(null, {
      route: '/deals/deal-1',
      workspace,
      routes: <Route path="/deals/:id" element={<DealDetail />} />,
    })

    expect(await screen.findByText('Data residency concern')).toBeInTheDocument()
    expect(screen.getByText('Security review blocked')).toBeInTheDocument()

    // Resolve concern
    const concernItem = screen.getByText('Data residency concern').closest('li')
    await user.click(within(concernItem).getByRole('button', { name: /resolve/i }))
    await waitFor(() => {
      expect(updateConcern).toHaveBeenCalledWith('deal-1', 'con-1', { status: 'resolved' })
    })
    expect(await within(concernItem).findByText('resolved')).toBeInTheDocument()
    expect(within(concernItem).getByRole('button', { name: /reopen/i })).toBeInTheDocument()

    // Dismiss objection
    const objectionItem = screen.getByText('Security review blocked').closest('li')
    await user.click(within(objectionItem).getByRole('button', { name: /dismiss/i }))
    await waitFor(() => {
      expect(updateObjection).toHaveBeenCalledWith('deal-1', 'obj-1', { status: 'dismissed' })
    })
    expect(await within(objectionItem).findByText('dismissed')).toBeInTheDocument()

    // Reopen objection
    await user.click(within(objectionItem).getByRole('button', { name: /reopen/i }))
    await waitFor(() => {
      expect(updateObjection).toHaveBeenCalledWith('deal-1', 'obj-1', { status: 'open' })
    })
    expect(await within(objectionItem).findByText('unresolved')).toBeInTheDocument()
  })
})
