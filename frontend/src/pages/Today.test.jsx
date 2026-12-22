import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, useParams } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import Shell from '../components/Shell'
import Today from './Today'
import Portfolio from './Portfolio'
import { SAMPLE_ONBOARDING_NOTE } from '../services/demo'
import { createTestWorkspace, renderWithProviders } from '../test/render'

const daysAgo = (days) => new Date(Date.now() - days * 86400000).toISOString()

function DealDestination() {
  const { id } = useParams()
  return <div>Brief view for {id}</div>
}

describe('Today page', () => {
  it('ranks open deals deterministically by open objections, risk, then 14+ day staleness with one crisp reason line per deal and excludes closed deals', async () => {
    const user = userEvent.setup()
    const deals = [
      {
        id: 'deal-won',
        company: 'Orbit Manufacturing',
        value: 9000000,
        currency: 'INR',
        stage: 'Closed Won',
        status: 'Won',
        owner: 'Dev',
        openObjections: 3,
        lastInteractionAt: daysAgo(2),
      },
      {
        id: 'deal-lost',
        company: 'Legacy Corp',
        value: 8000000,
        currency: 'INR',
        stage: 'Closed Lost',
        status: 'Lost',
        owner: 'Dev',
        openObjections: 2,
        lastInteractionAt: daysAgo(40),
      },
      {
        id: 'deal-obj-1',
        company: 'Alpha Security',
        value: 1000000,
        currency: 'INR',
        stage: 'Proposal',
        status: 'On Track',
        owner: 'Rhea',
        openObjections: 1,
        lastInteractionAt: daysAgo(6),
      },
      {
        id: 'deal-obj-2',
        company: 'Beta Cloud',
        value: 500000,
        currency: 'INR',
        stage: 'Negotiation',
        status: 'At Risk',
        owner: 'Rhea',
        openObjections: 2,
        lastInteractionAt: daysAgo(3),
      },
      {
        id: 'deal-risk-high',
        company: 'Gamma Health',
        value: 1200000,
        currency: 'INR',
        stage: 'Discovery',
        status: 'At Risk',
        owner: 'Arjun',
        openObjections: 0,
        lastInteractionAt: daysAgo(18),
      },
      {
        id: 'deal-risk-med',
        company: 'Delta Finance',
        value: 1500000,
        currency: 'INR',
        stage: 'Proposal',
        status: 'Stalled',
        owner: 'Dev',
        openObjections: 0,
        lastInteractionAt: daysAgo(10),
      },
      {
        id: 'deal-stale',
        company: 'Epsilon Retail',
        value: 2000000,
        currency: 'INR',
        stage: 'Discovery',
        status: 'On Track',
        owner: 'Arjun',
        openObjections: 0,
        lastInteractionAt: daysAgo(16),
      },
      {
        id: 'deal-healthy',
        company: 'Zeta Media',
        value: 700000,
        currency: 'INR',
        stage: 'Discovery',
        status: 'New',
        owner: 'Dev',
        openObjections: 0,
        lastInteractionAt: daysAgo(2),
      },
    ]

    const priorityDeals = [
      {
        ...deals[2],
        reasons: ['f7f6d820-29f2-4a20-a1b2-999999999999'],
      },
      {
        ...deals[3],
        reasons: ['SOC 2 report missing'],
      },
    ]

    const workspace = createTestWorkspace({
      api: {
        getDashboard: async () => ({
          metrics: { totalDeals: deals.length, pipelineValue: 6900000, atRiskDeals: 2, valueAtRisk: 1700000, recentActivity: 4 },
          deals,
          priorityDeals,
          interactions: [],
          pipeline: [],
        }),
      },
    })

    renderWithProviders(null, {
      route: '/',
      workspace,
      routes: (
        <>
          <Route path="/" element={<Today />} />
          <Route path="/deals/:id" element={<DealDestination />} />
        </>
      ),
    })

    const list = await screen.findByRole('list', { name: 'Deals needing focus' })
    const items = within(list).getAllByRole('listitem')
    const order = items.map((el) => el.getAttribute('data-company'))

    expect(order).toEqual([
      'Beta Cloud',
      'Alpha Security',
      'Gamma Health',
      'Delta Finance',
      'Epsilon Retail',
      'Zeta Media',
    ])

    // Closed deals excluded
    expect(screen.queryByText('Orbit Manufacturing')).not.toBeInTheDocument()
    expect(screen.queryByText('Legacy Corp')).not.toBeInTheDocument()

    // One crisp reason line per deal, no raw UUID leakage
    expect(within(items[0]).getByText(/SOC 2 report missing/i)).toBeInTheDocument()
    expect(within(items[1]).getByText(/1 open objection/i)).toBeInTheDocument()
    expect(screen.queryByText(/f7f6d820-29f2-4a20-a1b2-999999999999/)).not.toBeInTheDocument()
    expect(within(items[2]).getByText(/Marked At Risk · 18d silent/i)).toBeInTheDocument()
    expect(within(items[3]).getByText(/Stalled · 10d silent/i)).toBeInTheDocument()
    expect(within(items[4]).getByText(/16d since last interaction/i)).toBeInTheDocument()

    // Clicking a row navigates straight to /deals/:id
    await user.click(within(items[0]).getByRole('link'))
    expect(await screen.findByText('Brief view for deal-obj-2')).toBeInTheDocument()
  })

  it('renders paste-a-note onboarding for zero-deal workspaces, fills sample note, creates deal + interaction, and opens its Brief', async () => {
    const user = userEvent.setup()
    const createDeal = vi.fn(async (payload) => ({ id: 'deal-new-42', ...payload }))
    const addInteraction = vi.fn(async (_dealId, payload) => ({ id: 'int-new-1', ...payload }))

    const workspace = createTestWorkspace({
      api: {
        getDashboard: async () => ({
          metrics: { totalDeals: 0, pipelineValue: 0, atRiskDeals: 0, valueAtRisk: 0, recentActivity: 0 },
          deals: [],
          priorityDeals: [],
          interactions: [],
          pipeline: [],
        }),
        createDeal,
        addInteraction,
      },
    })

    renderWithProviders(null, {
      route: '/',
      workspace,
      routes: (
        <>
          <Route path="/" element={<Today />} />
          <Route path="/deals/:id" element={<DealDestination />} />
        </>
      ),
    })

    expect(await screen.findByRole('heading', { name: 'Paste a meeting note and see your brief.' })).toBeInTheDocument()
    expect(screen.queryByText('Pipeline by stage')).not.toBeInTheDocument()

    // Try a sample note fills Acme Technologies + INT-1041 content
    await user.click(screen.getByRole('button', { name: 'Try a sample note' }))
    expect(screen.getByLabelText('Company name')).toHaveValue(SAMPLE_ONBOARDING_NOTE.company)
    expect(screen.getByLabelText('Meeting note')).toHaveValue(SAMPLE_ONBOARDING_NOTE.content)

    await user.click(screen.getByRole('button', { name: 'Create deal & see brief' }))

    await waitFor(() => {
      expect(createDeal).toHaveBeenCalledWith({
        company: 'Acme Technologies',
        value: 0,
        stage: 'Discovery',
        status: 'New',
      })
    })
    expect(addInteraction).toHaveBeenCalledWith('deal-new-42', {
      type: 'meeting',
      title: SAMPLE_ONBOARDING_NOTE.title,
      content: SAMPLE_ONBOARDING_NOTE.content,
    })
    expect(await screen.findByText('Brief view for deal-new-42')).toBeInTheDocument()
  })

  it('renders 4 primary nav items (Today, Deals, Portfolio, Settings) on desktop and mobile', async () => {
    const user = userEvent.setup()
    const workspace = createTestWorkspace()

    renderWithProviders(null, {
      route: '/',
      workspace,
      routes: (
        <Route path="/" element={<Shell />}>
          <Route index element={<div>Today view</div>} />
          <Route path="deals" element={<div>Deals view</div>} />
          <Route path="portfolio" element={<div>Portfolio view</div>} />
          <Route path="settings" element={<div>Settings view</div>} />
        </Route>
      ),
    })

    const desktopNav = screen.getByRole('navigation', { name: 'Primary' })
    const desktopLinks = within(desktopNav).getAllByRole('link')
    expect(desktopLinks.map((l) => l.textContent.trim())).toEqual(['Today', 'Deals', 'Portfolio', 'Settings'])
    expect(desktopLinks.map((l) => l.getAttribute('href'))).toEqual(['/', '/deals', '/portfolio', '/settings'])

    // Open mobile navigation drawer and verify the same 4 items
    await user.click(screen.getByRole('button', { name: 'Open navigation' }))
    const navs = screen.getAllByRole('navigation', { name: 'Primary' })
    expect(navs.length).toBe(2)
    const mobileLinks = within(navs[1]).getAllByRole('link')
    expect(mobileLinks.map((l) => l.textContent.trim())).toEqual(['Today', 'Deals', 'Portfolio', 'Settings'])
  })

  it('renders Portfolio with pipeline charts and intelligence panels', async () => {
    const deals = [
      {
        id: 'deal-acme',
        company: 'Acme Technologies',
        value: 1500000,
        currency: 'INR',
        stage: 'Proposal',
        status: 'At Risk',
        owner: 'Rhea Kapoor',
        summary: 'Security review pending.',
        openObjections: 1,
        openConcerns: 1,
        lastInteractionAt: daysAgo(5),
      },
    ]
    const interactions = [
      {
        id: 'INT-1042',
        dealId: 'deal-acme',
        type: 'email',
        date: daysAgo(5),
        title: 'Security questionnaire',
        content: 'Customer requires SOC 2 Type II evidence before legal review.',
        memoryStatus: 'synced',
        company: 'Acme Technologies',
      },
    ]

    const workspace = createTestWorkspace({
      api: {
        getDashboard: async () => ({
          metrics: { totalDeals: 1, pipelineValue: 1500000, atRiskDeals: 1, valueAtRisk: 1500000, recentActivity: 1 },
          deals,
          priorityDeals: [{ ...deals[0], reasons: ['SOC 2 required'] }],
          interactions,
          pipeline: [{ stage: 'Proposal', count: 1, value: 1500000 }],
        }),
        getIntelligence: async () => ({
          deals,
          concerns: [
            {
              id: 'c1',
              dealId: 'deal-acme',
              label: 'SOC 2 required',
              detail: 'Security evidence needed',
              category: 'security',
              severity: 'high',
              status: 'open',
              sourceInteractionIds: ['INT-1042'],
            },
          ],
          objections: [
            {
              id: 'o1',
              dealId: 'deal-acme',
              label: 'No legal review without SOC 2',
              quote: 'requires SOC 2 Type II evidence',
              status: 'open',
              sourceInteractionIds: ['INT-1042'],
            },
          ],
          interactions,
          memorySync: { synced: 1, pending: 0, failed: 0, notConfigured: 0 },
        }),
      },
    })

    renderWithProviders(<Portfolio />, { route: '/portfolio', workspace })

    expect(await screen.findByRole('heading', { name: 'Portfolio' })).toBeInTheDocument()
    expect(screen.getByText('Pipeline by stage')).toBeInTheDocument()
    expect(screen.getByText('Deal status mix')).toBeInTheDocument()
    expect(await screen.findByText('Risk exposure by deal')).toBeInTheDocument()
    expect(screen.getByText('Recurring concerns')).toBeInTheDocument()
    expect(screen.getByText('Memory Sync health')).toBeInTheDocument()
    const quoteButton = screen.getByRole('button', { name: /requires SOC 2 Type II evidence/i })
    expect(quoteButton).toBeInTheDocument()
    await userEvent.setup().click(quoteButton)
    const dialog = await screen.findByRole('dialog', { name: 'Source interaction' })
    expect(dialog.querySelector('mark[data-highlighted="true"]')).toHaveTextContent('requires SOC 2 Type II evidence')
  })
})
