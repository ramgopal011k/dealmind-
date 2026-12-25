import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Briefcase,
  FileText,
  Layers,
  Menu,
  MessageSquare,
  Quote as QuoteIcon,
  Share2,
  Upload,
  X,
} from 'lucide-react'
import { getAuthConfig } from '../services/api'
import BrandMark from '../components/BrandMark'
import LandingPreview from '../components/LandingPreview'
import { ThemeDropdown } from '../components/ThemeSwitcher'

const NAV_LINKS = [
  { href: '#features', label: 'Features' },
  { href: '#how-it-works', label: 'How it works' },
  { href: '#preview', label: 'Preview' },
]

const FEATURES = [
  {
    icon: Briefcase,
    title: 'Deal Management',
    description:
      'Keep every deal organized with stage, status, value, owner, and linked contacts in one clean pipeline.',
  },
  {
    icon: Upload,
    title: 'Conversation Intelligence',
    description:
      'Paste or upload .txt, .md, .vtt, or .srt transcripts with speaker labels preserved so key context stays attached to the deal.',
  },
  {
    icon: FileText,
    title: 'AI-Generated Briefs',
    description:
      'Turn recorded deal history into auto-saved, structured briefs — with a deterministic fallback whenever AI is unavailable.',
  },
  {
    icon: MessageSquare,
    title: 'Ask DealMind',
    description:
      'Ask questions about a deal from the deal page or slide-over drawer (⌘J) and inspect cited source interactions.',
  },
  {
    icon: Layers,
    title: 'Notes and Context',
    description:
      'Log calls, emails, meetings, and notes alongside tracked concerns, objections, commitments, and a What Changed diff.',
  },
  {
    icon: Share2,
    title: 'Exportable Briefs',
    description:
      'Preview before copying for WhatsApp or Slack, or printing a Paper PDF. Internal notes, risk levels, and transcripts stay off by default.',
  },
]

const STEPS = [
  {
    number: '01',
    title: 'Organize your deals',
    description:
      'Create a deal in seconds and track its stage, status, value, owner, and stakeholder contacts.',
  },
  {
    number: '02',
    title: 'Add conversations, notes and relevant information',
    description:
      'Record calls, emails, meetings, and notes, or upload call transcripts to build a searchable history.',
  },
  {
    number: '03',
    title: 'Generate briefs and use your deal intelligence',
    description:
      'Walk into calls with auto-saved briefs, ask questions grounded in recorded interactions, and export only what you choose.',
  },
]

export default function Landing() {
  const [selfSignup, setSelfSignup] = useState(import.meta.env.VITE_ALLOW_SELF_SIGNUP === 'true')
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    let active = true
    getAuthConfig()
      .then((config) => {
        if (active && typeof config?.self_signup === 'boolean') {
          setSelfSignup(config.self_signup)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (event) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [menuOpen])

  const primaryTo = selfSignup ? '/signup' : '/login'
  const primaryLabel = selfSignup ? 'Get started' : 'Log in'

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      {/* Header / navigation */}
      <header
        className="sticky top-0 z-40 border-b border-line backdrop-blur-md"
        style={{ backgroundColor: 'var(--dm-topbar-bg)' }}
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link to="/" className="flex items-center gap-2.5 rounded-lg">
            <BrandMark size={30} />
            <span className="font-display text-[17px] font-bold tracking-[-0.025em] text-ink">
              DealMind
            </span>
          </Link>

          <nav className="hidden items-center gap-7 md:flex" aria-label="Landing navigation">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="text-[13.5px] font-medium text-ink-2 transition-colors hover:text-ink"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="hidden items-center gap-2 md:flex">
            <ThemeDropdown />
            <Link to="/login" className="btn btn-ghost">
              Log in
            </Link>
            {selfSignup && (
              <Link to="/signup" className="btn btn-primary">
                Get started
              </Link>
            )}
          </div>

          <div className="flex items-center gap-1.5 md:hidden">
            <ThemeDropdown />
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={menuOpen}
              className="flex size-9 items-center justify-center rounded-lg border border-line bg-surface text-ink-2 hover:bg-hover hover:text-ink"
            >
              {menuOpen ? <X className="size-4.5" aria-hidden="true" /> : <Menu className="size-4.5" aria-hidden="true" />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav
            aria-label="Mobile navigation"
            className="border-t border-line bg-surface px-5 py-4 md:hidden"
          >
            <div className="flex flex-col gap-1">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMenuOpen(false)}
                  className="rounded-lg px-3 py-2.5 text-[14.5px] font-medium text-ink-2 hover:bg-hover hover:text-ink"
                >
                  {link.label}
                </a>
              ))}
            </div>
            <div className="mt-4 flex flex-col gap-2 border-t border-line pt-4">
              <Link
                to="/login"
                onClick={() => setMenuOpen(false)}
                className="btn btn-ghost w-full justify-center"
              >
                Log in
              </Link>
              {selfSignup && (
                <Link
                  to="/signup"
                  onClick={() => setMenuOpen(false)}
                  className="btn btn-primary w-full justify-center"
                >
                  Get started
                </Link>
              )}
            </div>
          </nav>
        )}
      </header>

      <main>
        {/* Hero */}
        <section className="hairline-grid border-b border-line bg-surface">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-16 sm:px-8 lg:grid-cols-12 lg:py-24">
            <div className="lg:col-span-5">
              <p className="eyebrow">Sales memory &amp; meeting preparation</p>
              <h1 className="mt-4 font-display text-[36px] leading-[1.08] font-bold tracking-[-0.03em] text-ink sm:text-[46px]">
                Turn Every Conversation Into Your Next Winning Deal.
              </h1>
              <p className="mt-5 max-w-lg text-[15.5px] leading-[1.65] text-ink-2">
                DealMind helps you organize deal intelligence, capture customer conversations, understand objections, and create actionable deal briefs — all in one workspace.
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link to={primaryTo} className="btn btn-primary h-11 px-5 text-[14px]">
                  {primaryLabel}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
                <Link to="/demo" className="btn btn-soft h-11 px-5 text-[14px]">
                  Try sample demo
                </Link>
              </div>
              <p className="mt-4 text-[12.5px] text-ink-3">
                Every brief and answer cites recorded interactions.
              </p>
            </div>

            <div className="lg:col-span-7">
              <LandingPreview />
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="scroll-mt-20 border-b border-line bg-canvas">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 lg:py-24">
            <div className="max-w-2xl">
              <p className="eyebrow">Capabilities</p>
              <h2 className="mt-3 font-display text-[28px] leading-[1.15] font-bold tracking-[-0.025em] text-ink sm:text-[36px]">
                Built for calm, evidence-first deal prep.
              </h2>
              <p className="mt-3 text-[15px] leading-relaxed text-ink-2">
                Everything you need to keep conversations structured, spot unresolved objections, and walk into the next call prepared.
              </p>
            </div>

            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map(({ icon: Icon, title, description }) => (
                <article
                  key={title}
                  className="card flex flex-col p-6 transition-colors hover:border-line-2"
                >
                  <span className="flex size-10 items-center justify-center rounded-lg border border-brand-border bg-brand-soft text-brand-2">
                    <Icon className="size-4.5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 font-display text-[17px] font-semibold tracking-[-0.015em] text-ink">
                    {title}
                  </h3>
                  <p className="mt-2 text-[13.5px] leading-[1.6] text-ink-2">
                    {description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="scroll-mt-20 border-b border-line bg-surface">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 lg:py-24">
            <div className="max-w-2xl">
              <p className="eyebrow">How it works</p>
              <h2 className="mt-3 font-display text-[28px] leading-[1.15] font-bold tracking-[-0.025em] text-ink sm:text-[36px]">
                Three steps from raw notes to a ready brief.
              </h2>
            </div>

            <ol className="mt-12 grid gap-6 md:grid-cols-3">
              {STEPS.map((step) => (
                <li
                  key={step.number}
                  className="rounded-xl border border-line bg-canvas p-6"
                >
                  <span className="num inline-flex h-8 min-w-8 items-center justify-center rounded-md border border-brand-border bg-brand-soft px-2 text-[12.5px] font-semibold text-brand-2">
                    {step.number}
                  </span>
                  <h3 className="mt-4 font-display text-[18px] leading-snug font-semibold tracking-[-0.015em] text-ink">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-[13.5px] leading-[1.6] text-ink-2">
                    {step.description}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Product preview highlight */}
        <section id="preview" className="scroll-mt-20 border-b border-line bg-canvas">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 lg:py-24">
            <div className="grid items-center gap-10 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <p className="eyebrow">Evidence you can verify</p>
                <h2 className="mt-3 font-display text-[28px] leading-[1.15] font-bold tracking-[-0.025em] text-ink sm:text-[34px]">
                  Every quote opens the original interaction.
                </h2>
                <p className="mt-4 text-[14.5px] leading-[1.65] text-ink-2">
                  DealMind treats customer proof as a first-class object. Click any highlighted quote to inspect the full call, email, meeting, or transcript in context — and when you export a brief, you always see a preview first.
                </p>
                <ul className="mt-6 space-y-2.5 text-[13.5px] text-ink-2">
                  <li className="flex items-start gap-2.5">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand" aria-hidden="true" />
                    <span>Paper (light) and Ink (dark) reading modes built with IBM Plex Sans and Newsreader.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand" aria-hidden="true" />
                    <span>In-app nudges highlight stale deals (14+ days), overdue commitments, and high-risk objections.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand" aria-hidden="true" />
                    <span>Private workspace isolation with per-user daily AI quotas.</span>
                  </li>
                </ul>
              </div>

              <div className="lg:col-span-7">
                <div className="card overflow-hidden p-6 sm:p-8">
                  <div className="flex items-center justify-between gap-2 border-b border-line pb-4">
                    <span className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                      <QuoteIcon className="size-4 text-brand-2" aria-hidden="true" />
                      Customer quote spotlight
                    </span>
                    <span className="sample-tag shrink-0 whitespace-nowrap">Sample preview</span>
                  </div>
                  <blockquote className="mt-5 font-serif text-[21px] leading-[1.55] text-ink sm:text-[23px]">
                    <span className="quote-mark">
                      &ldquo;We need to confirm where customer data is stored before legal approves the agreement.&rdquo;
                    </span>
                  </blockquote>
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                    <span className="font-mono text-[12px] text-ink-3">
                      source: meeting · verified substring
                    </span>
                    <Link to="/demo" className="text-[13px] font-medium text-brand-2 hover:underline">
                      Explore sample workspace →
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="hairline-grid bg-surface">
          <div className="mx-auto max-w-4xl px-5 py-16 text-center sm:px-8 lg:py-24">
            <h2 className="font-display text-[30px] leading-[1.12] font-bold tracking-[-0.025em] text-ink sm:text-[40px]">
              Walk into every customer call prepared.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-[15px] leading-relaxed text-ink-2">
              Open your DealMind workspace to organize deals, track objections and commitments, and generate evidence-backed briefs.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link to={primaryTo} className="btn btn-primary h-11 px-6 text-[14px]">
                {primaryLabel}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <Link to="/demo" className="btn btn-ghost h-11 px-6 text-[14px]">
                Try sample demo
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-line bg-canvas">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex items-center gap-2.5">
            <BrandMark size={26} />
            <span className="font-display text-[15px] font-bold tracking-[-0.02em] text-ink">
              DealMind
            </span>
          </div>

          <nav className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] text-ink-2" aria-label="Footer navigation">
            {NAV_LINKS.map((link) => (
              <a key={link.href} href={link.href} className="hover:text-ink">
                {link.label}
              </a>
            ))}
            <Link to="/login" className="hover:text-ink">
              Log in
            </Link>
            <Link to="/demo" className="hover:text-ink">
              Sample demo
            </Link>
          </nav>

          <p className="text-[12.5px] text-ink-3">© 2026 DealMind</p>
        </div>
      </footer>
    </div>
  )
}
