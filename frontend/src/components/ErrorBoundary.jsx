import { Component } from 'react'

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }

  componentDidCatch(error, info) {
    if (this.props.onError) {
      this.props.onError(error, info)
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null })
  }

  handleReload = () => {
    window.location.reload()
  }

  render() {
    if (this.state.hasError) {
      return (
        <main
          role="alert"
          className="flex min-h-screen items-center justify-center bg-canvas px-6 py-12 text-ink"
        >
          <div className="card w-full max-w-md p-6 sm:p-8">
            <p className="eyebrow">Something went wrong</p>
            <h1 className="mt-2 font-display text-[22px] font-bold tracking-[-0.02em] text-ink">
              DealMind hit an unexpected error.
            </h1>
            <p className="mt-2 text-[14px] leading-relaxed text-ink-2">
              You can try rendering this view again or reload the page.
            </p>
            {this.state.error?.message && (
              <p className="mt-3 rounded-lg border border-line bg-inset px-3 py-2 font-mono text-[12px] text-ink-3 break-words">
                {this.state.error.message}
              </p>
            )}
            <div className="mt-5 flex flex-wrap gap-2.5">
              <button type="button" onClick={this.handleReset} className="btn btn-primary">
                Try again
              </button>
              <button type="button" onClick={this.handleReload} className="btn btn-soft">
                Reload page
              </button>
            </div>
          </div>
        </main>
      )
    }

    return this.props.children
  }
}
