import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, Route, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import DealDetail from './DealDetail'
import { createTestWorkspace, renderWithProviders } from '../test/render'

const DEAL_A = {
  id: 'deal-a',
  company: 'Acme Corp',
  value: 2500000,
  currency: 'INR',
  stage: 'Negotiation',
  status: 'At Risk',
  owner: 'Asha',
  healthScore: 42,
  createdAt: '2026-11-01T10:00:00Z',
  lastInteractionAt: '2026-12-10T10:00:00Z',
  interactions: [
    {
      id: 'int-a1',
      dealId: 'deal-a',
      type: 'call',
      date: '2026-12-10T10:00:00Z',
      title: 'Security review call',
      content: 'Customer needs SOC2 summary before signing.',
      memoryStatus: 'synced',
    },
  ],
  concerns: [],
  objections: [],
}

const DEAL_B = {
  id: 'deal-b',
  company: 'Northwind Traders',
  value: 1800000,
  currency: 'INR',
  stage: 'Discovery',
  status: 'On Track',
  owner: 'Rohan',
  healthScore: 78,
  createdAt: '2026-11-15T10:00:00Z',
  lastInteractionAt: '2026-12-12T10:00:00Z',
  interactions: [
    {
      id: 'int-b1',
      dealId: 'deal-b',
      type: 'note',
      date: '2026-12-12T10:00:00Z',
      title: 'Kickoff note',
      content: 'Stakeholders aligned on Q1 pilot scope.',
      memoryStatus: 'synced',
    },
  ],
  concerns: [],
  objections: [],
}

function LocationProbe() {
  const location = useLocation()
  return (
    <div data-testid="location-state">
      {JSON.stringify(location.state ?? null)}
    </div>
  )
}

function TestLayout() {
  return (
    <div>
      <nav>
        <Link to="/deals/deal-b">Go to Deal B</Link>
        <Link to="/deals/deal-a">Back to Deal A</Link>
      </nav>
      <LocationProbe />
      <DealDetail />
    </div>
  )
}

describe('DealDetail state reset and citation highlight cleanup', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders saved Brief immediately on open and clears chat, brief, and draft interaction text when switching deals', async () => {
    const user = userEvent.setup()
    const getBrief = vi.fn(async (id) =>
      id === 'deal-a'
        ? {
            generatedAt: '2026-12-12T10:00:00Z',
            generationMode: 'ai',
            status: 'ready',
            isStale: false,
            riskLevel: 'high',
            headline: 'Acme security blocker active',
            customerOverview: 'Acme needs SOC2 proof.',
            previousConcerns: [],
            recentDevelopments: [],
            unresolvedObjections: [],
            suggestedQuestions: [],
            recommendations: [],
            references: [],
          }
        : {
            generatedAt: '2026-12-12T11:00:00Z',
            generationMode: 'deterministic',
            status: 'ready',
            isStale: false,
            riskLevel: 'low',
            headline: 'Northwind Q1 pilot aligned',
            customerOverview: 'Stakeholders aligned on Q1 pilot scope.',
            previousConcerns: [],
            recentDevelopments: [],
            unresolvedObjections: [],
            suggestedQuestions: [],
            recommendations: [],
            references: [],
          },
    )
    const generateBriefing = vi.fn()
    const workspace = createTestWorkspace({
      api: {
        getDeal: async (id) => (id === 'deal-a' ? DEAL_A : DEAL_B),
        getBrief,
        generateBriefing,
        askDealMind: async () => ({
          answer: 'Acme asked for SOC2 report during the security review call.',
          evidence: [],
          confidence: 'high',
        }),
      },
    })

    renderWithProviders(null, {
      route: '/deals/deal-a',
      workspace,
      routes: <Route path="/deals/:id" element={<TestLayout />} />,
    })

    expect(await screen.findByRole('heading', { name: 'Acme Corp' })).toBeInTheDocument()

    // Saved Brief displays immediately with zero click required and zero manual generation calls
    expect(await screen.findByText('Acme security blocker active')).toBeInTheDocument()
    expect(getBrief).toHaveBeenCalledWith('deal-a')
    expect(generateBriefing).not.toHaveBeenCalled()

    // Populate Ask DealMind chat on Deal A
    await user.click(screen.getByRole('tab', { name: 'Ask DealMind' }))
    const askInput = screen.getByLabelText('Ask DealMind a question')
    await user.type(askInput, 'What did Acme ask about security?')
    await user.click(screen.getByRole('button', { name: 'Send question' }))
    expect(await screen.findByText('Acme asked for SOC2 report during the security review call.')).toBeInTheDocument()

    // Populate draft interaction note on Deal A
    await user.click(screen.getByRole('tab', { name: 'Timeline' }))
    const noteInput = screen.getByLabelText('New interaction note')
    await user.type(noteInput, 'Unsaved draft note for Acme')
    expect(noteInput).toHaveValue('Unsaved draft note for Acme')

    // Switch directly to Deal B (resets back to Brief tab)
    await user.click(screen.getByRole('link', { name: 'Go to Deal B' }))
    expect(await screen.findByRole('heading', { name: 'Northwind Traders' })).toBeInTheDocument()

    expect(screen.queryByText('Acme security blocker active')).not.toBeInTheDocument()
    expect(await screen.findByText('Northwind Q1 pilot aligned')).toBeInTheDocument()
    expect(screen.getByText('Deterministic fallback')).toBeInTheDocument()
    expect(screen.queryByText('Acme asked for SOC2 report during the security review call.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Timeline' }))
    expect(screen.getByLabelText('New interaction note')).toHaveValue('')
  })

  it('clears location.state.citeId after applying highlight so revisiting does not replay it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const workspace = createTestWorkspace({
      api: {
        getDeal: async (id) => (id === 'deal-a' ? DEAL_A : DEAL_B),
      },
    })

    renderWithProviders(null, {
      route: { pathname: '/deals/deal-a', state: { citeId: 'int-a1', citeKey: 123 } },
      workspace,
      routes: <Route path="/deals/:id" element={<TestLayout />} />,
    })

    expect(await screen.findByRole('heading', { name: 'Acme Corp' })).toBeInTheDocument()
    expect(screen.getByTestId('location-state').textContent).toContain('int-a1')

    await act(async () => {
      vi.advanceTimersByTime(200)
    })

    await waitFor(() => {
      expect(screen.getByTestId('location-state').textContent).toBe('null')
    })

    // Highlight stays persistently on the cited article until dismissed
    const citedArticle = screen.getByText('Customer needs SOC2 summary before signing.').closest('article')
    expect(citedArticle.className).toContain('bg-brand-soft')

    await act(async () => {
      vi.advanceTimersByTime(3000)
    })
    expect(citedArticle.className).toContain('bg-brand-soft')

    const dismissButton = screen.getByRole('button', { name: 'Dismiss highlight' })
    await act(async () => {
      dismissButton.click()
    })
    expect(citedArticle.className).not.toContain('bg-brand-soft')
  })
})
