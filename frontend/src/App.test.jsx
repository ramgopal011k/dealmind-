import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const authState = { session: null }

vi.mock('./services/api', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    subscribeSession: (onSession) => {
      onSession(authState.session, 'INITIAL_SESSION')
      return () => {}
    },
    getAuthConfig: vi.fn().mockResolvedValue({ self_signup: false }),
    getAccount: vi.fn().mockResolvedValue({
      id: 'user-1',
      workspace_id: 'ws-1',
      workspace_name: 'Acme Workspace',
      workspace_timezone: 'UTC',
      full_name: 'Test Rep',
      email: 'rep@example.com',
      role: 'owner',
    }),
    workspaceApi: vi.fn(() => ({
      getDashboard: vi.fn().mockResolvedValue({
        metrics: { totalDeals: 0, pipelineValue: 0, atRiskDeals: 0, recentActivity: 0, wonValue: 0, valueAtRisk: 0 },
        deals: [],
        interactions: [],
        pipeline: [],
        priorityDeals: [],
      }),
      getDeals: vi.fn().mockResolvedValue([]),
      getNudges: vi.fn().mockResolvedValue({ staleDays: 14, count: 0, items: [] }),
    })),
  }
})

import App from './App'

describe('App routing', () => {
  it('renders the Landing page on / when signed out and navigates to /login on Log in click', async () => {
    const user = userEvent.setup()
    authState.session = null
    window.history.pushState({}, '', '/')
    render(<App />)

    expect(
      await screen.findByRole('heading', {
        name: 'Turn Every Conversation Into Your Next Winning Deal.',
      }),
    ).toBeInTheDocument()

    const loginLinks = screen.getAllByRole('link', { name: /Log in/i })
    await user.click(loginLinks[0])
    expect(await screen.findByText(/Know what was said before every call/i)).toBeInTheDocument()
    expect(window.location.pathname).toBe('/login')
  })

  it('redirects protected routes like /deals to /login when signed out', async () => {
    authState.session = null
    window.history.pushState({}, '', '/deals')
    render(<App />)

    expect(await screen.findByText(/Know what was said before every call/i)).toBeInTheDocument()
    expect(window.location.pathname).toBe('/login')
  })

  it('renders the dashboard on / when signed in', async () => {
    authState.session = { user: { id: 'user-1' } }
    window.history.pushState({}, '', '/')
    render(<App />)

    expect(await screen.findByRole('navigation', { name: 'Primary' })).toBeInTheDocument()
    expect(
      screen.queryByRole('heading', {
        name: 'Turn Every Conversation Into Your Next Winning Deal.',
      }),
    ).not.toBeInTheDocument()
  })

  it('keeps /reset-password accessible', async () => {
    authState.session = null
    window.history.pushState({}, '', '/reset-password')
    render(<App />)

    expect(await screen.findByRole('heading', { name: /password/i })).toBeInTheDocument()
  })
})
