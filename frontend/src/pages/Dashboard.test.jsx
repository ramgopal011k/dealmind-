import { screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Dashboard from './Dashboard'
import { createTestWorkspace, renderWithProviders } from '../test/render'

const LIVE_DASHBOARD_PAYLOAD = {
  metrics: {
    total_deals: 1,
    pipeline_value: 2500000,
    at_risk_deals: 1,
    recent_activity: 2,
    won_value: 0,
    value_at_risk: 2500000,
  },
  deals: [
    {
      id: '11111111-1111-1111-1111-111111111111',
      company_name: 'Zenith Payments',
      deal_value: 2500000,
      currency: 'INR',
      stage: 'Negotiation',
      status: 'At Risk',
      recorded_status: 'At Risk',
      owner_name: 'Asha',
      summary: 'Pending InfoSec approval before final sign-off.',
      created_at: '2026-12-01T10:00:00Z',
      updated_at: '2026-12-10T10:00:00Z',
      last_interaction_at: '2026-12-10T10:00:00Z',
      interaction_count: 3,
      open_concerns: 1,
      open_objections: 1,
      risk_level: 'High',
    },
  ],
  priority_deals: [
    {
      deal: {
        id: '11111111-1111-1111-1111-111111111111',
        company_name: 'Zenith Payments',
        deal_value: 2500000,
        currency: 'INR',
        stage: 'Negotiation',
        status: 'At Risk',
        recorded_status: 'At Risk',
        owner_name: 'Asha',
        summary: 'Pending InfoSec approval before final sign-off.',
        created_at: '2026-12-01T10:00:00Z',
        updated_at: '2026-12-10T10:00:00Z',
        last_interaction_at: '2026-12-10T10:00:00Z',
        interaction_count: 3,
        open_concerns: 1,
        open_objections: 1,
        risk_level: 'High',
      },
      reasons: [
        {
          id: 'sig-1',
          label: 'Security review pending',
          detail: 'Waiting on SOC2 documentation',
          category: 'security',
          severity: 'high',
          status: 'open',
          raised_at: '2026-12-10T10:00:00Z',
          source_interaction_ids: ['int-1'],
        },
        {
          id: 'sig-2',
          label: 'Budget approval stalled',
          detail: 'CFO review delayed',
          category: 'pricing',
          severity: 'medium',
          status: 'open',
          raised_at: '2026-12-09T10:00:00Z',
          source_interaction_ids: ['int-2'],
        },
      ],
    },
  ],
  interactions: [],
  pipeline: [{ stage: 'Negotiation', count: 1, value: 2500000 }],
}

describe('Dashboard live-mode priorityDeals normalization', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('unwraps { deal, reasons: Signal[] } from getDashboard() and renders company, value, and reason labels without crashing', async () => {
    vi.resetModules()
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co')
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'anon-key')

    vi.doMock('@supabase/supabase-js', () => ({
      createClient: () => ({
        auth: {
          getSession: async () => ({
            data: { session: { user: { id: 'user-1' }, access_token: 'tok-1' } },
            error: null,
          }),
          onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
          startAutoRefresh: async () => {},
          stopAutoRefresh: async () => {},
        },
      }),
    }))

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => LIVE_DASHBOARD_PAYLOAD,
      })),
    )

    const { workspaceApi } = await import('../services/api')
    const api = workspaceApi('user-1')
    const dashboardData = await api.getDashboard()

    expect(dashboardData.priorityDeals).toHaveLength(1)
    expect(dashboardData.priorityDeals[0].company).toBe('Zenith Payments')
    expect(dashboardData.priorityDeals[0].value).toBe(2500000)
    expect(dashboardData.priorityDeals[0].reasons).toEqual([
      'Security review pending',
      'Budget approval stalled',
    ])

    const workspace = createTestWorkspace({
      api: {
        getDashboard: async () => dashboardData,
      },
    })

    renderWithProviders(<Dashboard />, { route: '/', workspace })

    expect(await screen.findByText('Security review pending')).toBeInTheDocument()
    expect(screen.getByText('Budget approval stalled')).toBeInTheDocument()
    expect(screen.getAllByText('Zenith Payments').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('₹25.00 L').length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText(/\[object Object\]/)).not.toBeInTheDocument()
    expect(screen.queryByText('Untitled deal')).not.toBeInTheDocument()
  })
})
