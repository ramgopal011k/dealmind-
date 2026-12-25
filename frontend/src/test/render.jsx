import { render } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { InteractionViewerProvider } from '../components/Quote'
import { ToastProvider } from '../components/primitives'
import { WorkspaceContext } from '../lib/useConnection'
import { ThemeProvider } from '../lib/useTheme'

export function createTestWorkspace(overrides = {}) {
  const apiOverrides = overrides.api ?? {}
  return {
    mode: 'live',
    isDemo: false,
    account: {
      workspace_name: 'Acme Workspace',
      workspace_timezone: 'UTC',
      full_name: 'Test Rep',
      email: 'rep@example.com',
      role: 'rep',
      ...(overrides.account ?? {}),
    },
    path: (suffix) => suffix,
    signOut: async () => {},
    ...overrides,
    api: {
      getDashboard: async () => ({
        metrics: { totalDeals: 0, pipelineValue: 0, atRiskDeals: 0, valueAtRisk: 0, recentActivity: 0, wonValue: 0 },
        deals: [],
        priorityDeals: [],
        interactions: [],
        pipeline: [],
      }),
      getDeals: async () => [],
      getDeal: async () => null,
      createDeal: async (d) => ({ id: 'new-1', ...d }),
      updateDeal: async (id, d) => ({ id, ...d }),
      updateConcern: async (_dealId, id, d) => ({ id, ...d }),
      updateObjection: async (_dealId, id, d) => ({ id, ...d }),
      updateCommitment: async (_dealId, id, d) => ({ id, ...d }),
      updateWorkspaceTimezone: async (tz) => ({ workspace_timezone: tz }),
      addInteraction: async (_dealId, payload) => ({
        id: 'int-new',
        date: new Date().toISOString(),
        memoryStatus: 'not_configured',
        ...payload,
      }),
      getDealDiff: async (dealId) => ({
        deal_id: dealId,
        has_baseline: false,
        anchor_type: 'none',
        anchor_at: null,
        anchor_interaction_id: null,
        message: 'First meeting — no previous baseline yet.',
        new_interactions: [],
        opened_concerns: [],
        resolved_concerns: [],
        opened_objections: [],
        resolved_objections: [],
        opened_commitments: [],
        completed_commitments: [],
        deal_changes: [],
      }),
      uploadTranscript: async (_dealId, payload) => ({
        id: 'int-transcript',
        date: new Date().toISOString(),
        memoryStatus: 'not_configured',
        type: payload.type || 'call',
        title: payload.title || 'Transcript',
        content: payload.content || '',
      }),
      getBrief: async () => ({
        generatedAt: new Date().toISOString(),
        generationMode: 'deterministic',
        status: 'ready',
        isStale: false,
        riskLevel: 'low',
        headline: '',
        customerOverview: 'Saved brief overview.',
        previousConcerns: [],
        recentDevelopments: [],
        unresolvedObjections: [],
        suggestedQuestions: [],
        recommendations: [],
        references: [],
      }),
      generateBriefing: async () => ({
        generatedAt: new Date().toISOString(),
        generationMode: 'ai',
        status: 'ready',
        isStale: false,
        riskLevel: 'low',
        headline: 'Brief headline',
        customerOverview: 'Overview',
        previousConcerns: [],
        recentDevelopments: [],
        unresolvedObjections: [],
        suggestedQuestions: [],
        recommendations: [],
        references: [],
      }),
      askDealMind: async () => ({
        answer: 'Grounded answer.',
        evidence: [],
        confidence: 'high',
      }),
      getIntelligence: async () => ({ deals: [], concerns: [], objections: [], interactions: [], memorySync: null }),
      getContacts: async () => [],
      createContact: async (c) => ({ id: 'c-new', ...c }),
      updateContact: async (id, c) => ({ id, ...c }),
      getDealContacts: async () => [],
      linkDealContact: async (_dealId, c) => ({ id: c.contact_id ?? 'c-new', ...c }),
      unlinkDealContact: async () => {},
      ...apiOverrides,
    },
  }
}

export function renderWithProviders(ui, { route = '/', workspace = createTestWorkspace(), routes = null } = {}) {
  const content = routes ? <Routes>{routes}</Routes> : ui
  return {
    workspace,
    ...render(
      <ThemeProvider>
        <MemoryRouter initialEntries={[route]}>
          <ToastProvider>
            <InteractionViewerProvider>
              <WorkspaceContext.Provider value={workspace}>{content}</WorkspaceContext.Provider>
            </InteractionViewerProvider>
          </ToastProvider>
        </MemoryRouter>
      </ThemeProvider>,
    ),
  }
}

export { Route }
