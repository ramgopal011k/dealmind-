import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ErrorBoundary from './ErrorBoundary'

function Bomb({ shouldThrow }) {
  if (shouldThrow) {
    throw new Error('Boom in render')
  }
  return <p>Healthy view</p>
}

describe('ErrorBoundary', () => {
  it('renders children normally when no error occurs', () => {
    render(
      <ErrorBoundary>
        <Bomb shouldThrow={false} />
      </ErrorBoundary>,
    )
    expect(screen.getByText('Healthy view')).toBeInTheDocument()
  })

  it('catches render errors, shows fallback UI, and resets on Try again', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onError = vi.fn()
    const user = userEvent.setup()

    const { rerender } = render(
      <ErrorBoundary onError={onError}>
        <Bomb shouldThrow />
      </ErrorBoundary>,
    )

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('DealMind hit an unexpected error.')).toBeInTheDocument()
    expect(screen.getByText('Boom in render')).toBeInTheDocument()
    expect(onError).toHaveBeenCalledTimes(1)

    rerender(
      <ErrorBoundary onError={onError}>
        <Bomb shouldThrow={false} />
      </ErrorBoundary>,
    )
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByText('Healthy view')).toBeInTheDocument()

    spy.mockRestore()
  })
})
