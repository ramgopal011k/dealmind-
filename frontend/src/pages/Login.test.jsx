import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '../lib/useTheme'
import { SessionContext } from '../lib/useConnection'
import Login from './Login'

vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    authConfigured: true,
    getAuthConfig: async () => ({ self_signup: true }),
  }
})

describe('Login page brand mark and plain copy', () => {
  it('renders the shared BrandMark SVG, explains what DealMind does plainly, and avoids LockKeyhole or account jargon', async () => {
    const { container } = render(
      <ThemeProvider>
        <MemoryRouter initialEntries={['/login']}>
          <SessionContext.Provider value={{ ready: true, session: null, recovery: false }}>
            <Login initialMode="signin" />
          </SessionContext.Provider>
        </MemoryRouter>
      </ThemeProvider>,
    )

    // Shared brand mark SVG present
    expect(container.querySelector('[data-testid="brand-mark"]')).toBeInTheDocument()
    // No lock keyhole icon anywhere
    expect(container.querySelector('.lucide-lock-keyhole')).not.toBeInTheDocument()

    // Plain explanation of what DealMind does
    expect(
      screen.getByText(/DealMind turns your sales calls, emails, and notes/i),
    ).toBeInTheDocument()

    // Hero & sign-in description avoid "account"
    const heroSection = container.querySelector('main section')
    expect(heroSection.textContent.toLowerCase()).not.toContain('account')
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })
})
