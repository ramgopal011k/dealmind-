import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import Landing from './Landing'
import { ThemeProvider } from '../lib/useTheme'

vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    getAuthConfig: vi.fn().mockResolvedValue({ self_signup: false }),
  }
})

import { getAuthConfig } from '../services/api'

function renderLanding() {
  return render(
    <ThemeProvider>
      <MemoryRouter>
        <Landing />
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('Landing page', () => {
  it('renders hero, verified features, how it works, product preview, and footer', async () => {
    getAuthConfig.mockResolvedValueOnce({ self_signup: false })
    renderLanding()

    expect(
      screen.getByRole('heading', {
        name: 'Turn Every Conversation Into Your Next Winning Deal.',
      }),
    ).toBeInTheDocument()

    // Verified features
    for (const title of [
      'Deal Management',
      'Conversation Intelligence',
      'AI-Generated Briefs',
      'Ask DealMind',
      'Notes and Context',
      'Exportable Briefs',
    ]) {
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
    }

    // How it works steps
    expect(screen.getByRole('heading', { name: 'Organize your deals' })).toBeInTheDocument()
    expect(
      screen.getByRole('heading', {
        name: 'Add conversations, notes and relevant information',
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', {
        name: 'Generate briefs and use your deal intelligence',
      }),
    ).toBeInTheDocument()

    // Footer copyright
    expect(screen.getByText(/© 2026 DealMind/i)).toBeInTheDocument()

    // Hides Get started when self_signup is disabled
    expect(screen.queryByRole('link', { name: /Get started/i })).not.toBeInTheDocument()
  })

  it('shows Get started CTA when self_signup is enabled', async () => {
    getAuthConfig.mockResolvedValueOnce({ self_signup: true })
    renderLanding()

    const links = await screen.findAllByRole('link', { name: /Get started/i })
    expect(links.length).toBeGreaterThan(0)
    expect(links[0]).toHaveAttribute('href', '/signup')
  })

  it('switches interactive preview tabs between Brief, Timeline, and Ask DealMind', async () => {
    const user = userEvent.setup()
    getAuthConfig.mockResolvedValueOnce({ self_signup: false })
    renderLanding()

    await user.click(screen.getByRole('tab', { name: 'Timeline' }))
    expect(screen.getByText('Security review walkthrough')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Ask DealMind' }))
    expect(screen.getByText('What is blocking procurement right now?')).toBeInTheDocument()
  })

  it('toggles mobile navigation menu and closes on Escape', async () => {
    const user = userEvent.setup()
    getAuthConfig.mockResolvedValueOnce({ self_signup: false })
    renderLanding()

    await user.click(screen.getByRole('button', { name: 'Open navigation menu' }))
    expect(screen.getByRole('navigation', { name: 'Mobile navigation' })).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).not.toBeInTheDocument()
  })
})
