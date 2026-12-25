import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('./services/api', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    subscribeSession: (onSession) => {
      onSession(null, 'INITIAL_SESSION')
      return () => {}
    },
    getAuthConfig: vi.fn().mockResolvedValue({ self_signup: false }),
  }
})

import App from './App'

describe('App signed-out routing', () => {
  it('redirects / to /login without crashing when session is null', async () => {
    window.history.pushState({}, '', '/')
    render(<App />)
    expect(await screen.findByText(/Know what was said before every call/i)).toBeInTheDocument()
    expect(window.location.pathname).toBe('/login')
  })
})
