import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import Shell from './Shell'
import { createTestWorkspace, renderWithProviders } from '../test/render'

const DEALS = [
  {
    id: 'd1',
    company: 'Acme Corp',
    value: 1500000,
    stage: 'Discovery',
    status: 'On Track',
    owner: 'Asha',
    industry: 'SaaS',
    lastInteractionAt: '2026-12-10T10:00:00Z',
  },
]

const NUDGES = {
  staleDays: 14,
  count: 2,
  items: [
    {
      id: 'stale-d1',
      kind: 'stale_deal',
      dealId: 'd1',
      companyName: 'Acme Corp',
      title: 'No activity for 18 days',
      detail: 'Follow up to keep momentum.',
      severity: 'medium',
      occurredAt: '2026-12-05T10:00:00Z',
    },
    {
      id: 'obj-1',
      kind: 'high_risk_objection',
      dealId: 'd1',
      companyName: 'Acme Corp',
      title: 'Security review blocker',
      detail: 'Procurement approval is blocked.',
      severity: 'high',
      occurredAt: '2026-12-08T10:00:00Z',
    },
  ],
}

function renderShell(route = '/') {
  const workspace = createTestWorkspace({
    api: {
      getDeals: async () => DEALS,
      getDeal: async () => ({ ...DEALS[0], interactions: [], concerns: [], objections: [] }),
      getNudges: async () => NUDGES,
    },
  })

  return renderWithProviders(null, {
    route,
    workspace,
    routes: (
      <Route path="/" element={<Shell />}>
        <Route index element={<div>Today content</div>} />
        <Route path="deals/:id" element={<div>Deal detail content</div>} />
      </Route>
    ),
  })
}

describe('Shell Escape key handling', () => {
  it('closes mobile navigation drawer when Escape is pressed', async () => {
    const user = userEvent.setup()
    renderShell()

    await user.click(screen.getByRole('button', { name: 'Open navigation' }))
    expect(screen.getByRole('button', { name: 'Close navigation' })).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('button', { name: 'Close navigation' })).not.toBeInTheDocument()
  })

  it('closes GlobalSearch results popover on Escape even when focus is inside the results popover', async () => {
    const user = userEvent.setup()
    renderShell()

    const searchInput = screen.getByLabelText('Search deals')
    await user.click(searchInput)

    const resultButton = await screen.findByRole('button', { name: /Acme Corp/i })
    resultButton.focus()
    expect(resultButton).toHaveFocus()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('button', { name: /Acme Corp/i })).not.toBeInTheDocument()
  })

  it('closes Notifications, UserMenu, ThemeDropdown, and Ask DealMind drawer on Escape', async () => {
    const user = userEvent.setup()
    renderShell()

    // Notifications (live Nudges popover)
    await user.click(screen.getByRole('button', { name: /Notifications/i }))
    expect(await screen.findByText('No activity for 18 days')).toBeInTheDocument()
    expect(screen.getByText('Security review blocker')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByText('No activity for 18 days')).not.toBeInTheDocument()

    // UserMenu
    await user.click(screen.getByRole('button', { name: 'Profile menu' }))
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()

    // ThemeDropdown
    await user.click(screen.getByRole('button', { name: /Change theme/i }))
    expect(screen.getByRole('menu', { name: 'Color themes' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu', { name: 'Color themes' })).not.toBeInTheDocument()

    // Ask DealMind drawer
    await user.click(screen.getByRole('button', { name: 'Open Ask DealMind' }))
    expect(screen.getByRole('dialog', { name: 'Ask DealMind' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Ask DealMind' })).not.toBeInTheDocument()
  })
})
