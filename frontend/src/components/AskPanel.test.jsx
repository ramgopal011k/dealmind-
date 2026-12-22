import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../services/api'
import { WorkspaceContext } from '../lib/useConnection'
import AskPanel from './AskPanel'

function renderAskPanel(askDealMind) {
  const connection = {
    isDemo: false,
    api: {
      askDealMind,
    },
  }
  return render(
    <WorkspaceContext.Provider value={connection}>
      <AskPanel dealId="deal-1" company="Acme Corp" interactionCount={2} />
    </WorkspaceContext.Provider>,
  )
}

describe('AskPanel quota errors', () => {
  it('renders a clear UTC reset-time notice on HTTP 429 with resetsAt', async () => {
    const user = userEvent.setup()
    const askDealMind = vi.fn().mockRejectedValue(
      new ApiError('Daily Ask DealMind limit (30) reached. Resets at 2026-12-22T00:00:00Z.', 429, {
        resetsAt: '2026-12-22T00:00:00Z',
        retryAfter: 3600,
        bucket: 'ask',
        limit: 30,
      }),
    )

    renderAskPanel(askDealMind)
    await user.type(screen.getByLabelText('Ask DealMind a question'), 'What about security?')
    await user.click(screen.getByRole('button', { name: 'Send question' }))

    await waitFor(() => {
      expect(screen.getByTestId('quota-reset-notice')).toBeInTheDocument()
    })
    const notice = screen.getByTestId('quota-reset-notice')
    expect(notice).toHaveTextContent(/00:00 UTC/i)
    expect(notice).toHaveTextContent(/22 Dec/i)
    expect(notice).toHaveTextContent(/interactions/i)
    expect(screen.queryByRole('button', { name: 'Retry question' })).not.toBeInTheDocument()
  })

  it('renders a retry-after notice on HTTP 429 when only retryAfter is provided', async () => {
    const user = userEvent.setup()
    const askDealMind = vi.fn().mockRejectedValue(
      new ApiError('Too many requests. Wait a moment and try again.', 429, {
        retryAfter: 180,
      }),
    )

    renderAskPanel(askDealMind)
    await user.type(screen.getByLabelText('Ask DealMind a question'), 'Why was it delayed?')
    await user.click(screen.getByRole('button', { name: 'Send question' }))

    await waitFor(() => {
      expect(screen.getByTestId('quota-reset-notice')).toBeInTheDocument()
    })
    expect(screen.getByTestId('quota-reset-notice')).toHaveTextContent(/3 minutes/i)
  })

  it('keeps standard retry action for non-429 errors', async () => {
    const user = userEvent.setup()
    const askDealMind = vi.fn().mockRejectedValue(new ApiError('DealMind is temporarily unavailable.', 503))

    renderAskPanel(askDealMind)
    await user.type(screen.getByLabelText('Ask DealMind a question'), 'Next steps?')
    await user.click(screen.getByRole('button', { name: 'Send question' }))

    await waitFor(() => {
      expect(screen.getByText('DealMind is temporarily unavailable.')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('quota-reset-notice')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry question' })).toBeInTheDocument()
  })
})

describe('workspaceApi 429 quota parsing', () => {
  it('attaches resetsAt, retryAfter, bucket, and limit to thrown ApiError', async () => {
    vi.resetModules()
    vi.stubEnv('VITE_SUPABASE_URL', 'https://project.example.invalid')
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'anon-key')
    vi.doMock('@supabase/supabase-js', () => ({
      createClient: () => ({
        auth: {
          getSession: async () => ({
            data: {
              session: {
                user: { id: 'user-1' },
                access_token: 'token-1',
              },
            },
            error: null,
          }),
        },
      }),
    }))

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          detail: 'Daily Ask DealMind limit (30) reached. Resets at 2026-12-22T00:00:00Z.',
          bucket: 'ask',
          limit: 30,
          resets_at: '2026-12-22T00:00:00Z',
        }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': '3600',
          },
        },
      ),
    )

    try {
      const { workspaceApi, ApiError: FreshApiError } = await import('../services/api')
      await expect(workspaceApi('user-1').askDealMind('deal-1', 'Any blockers?')).rejects.toMatchObject({
        name: FreshApiError.name,
        status: 429,
        resetsAt: '2026-12-22T00:00:00Z',
        retryAfter: 3600,
        bucket: 'ask',
        limit: 30,
      })
    } finally {
      fetchSpy.mockRestore()
      vi.doUnmock('@supabase/supabase-js')
      vi.unstubAllEnvs()
      vi.resetModules()
    }
  })
})
