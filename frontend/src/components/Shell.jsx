import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Bell,
  ChevronRight,
  CircleAlert,
  Command,
  Database,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  Sparkles,
  Users,
  X,
} from 'lucide-react'
import { cx, formatCompact, formatRelative, initials, statusTone } from '../lib/format'
import { AgentDrawerContext, useConnection } from '../lib/useConnection'
import { resetDemoData } from '../services/demo'
import { Avatar, Badge, useToast } from './primitives'
import { ThemeDropdown } from './ThemeSwitcher'
import AgentDrawer from './AgentDrawer'

/* -------------------------------------------------------------------- logo */

function LogoMark({ size = 30 }) {
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center rounded-[9px] border border-brand-border bg-brand-soft"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" width={size * 0.6} height={size * 0.6} fill="none">
        <path
          d="M6 18V6h5.1c4 0 6.4 2.3 6.4 6s-2.4 6-6.4 6H6Z"
          stroke="var(--dm-brand-2)"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path d="M20 6v12" stroke="var(--dm-brand)" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </span>
  )
}

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/deals', label: 'Deals', icon: Users },
  { to: '/intelligence', label: 'AI Intelligence', icon: Sparkles },
]

/* ----------------------------------------------------------------- sidebar */

function SidebarContent({ onNavigate }) {
  const { account, isDemo, path } = useConnection()

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center px-4">
        <Link to={path('/')} onClick={onNavigate} className="group flex items-center gap-2.5 rounded-lg">
          <LogoMark />
          <span className="font-display text-[17px] font-bold tracking-[-0.025em] text-ink">DealMind</span>
        </Link>
      </div>

      <div className="px-3">
        <div className="flex w-full items-center gap-2.5 rounded-xl border border-line bg-inset px-3 py-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line-2 bg-raised text-[11.5px] font-semibold text-ink-2">
            {initials(account.workspace_name)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-semibold text-ink">{account.workspace_name}</span>
            <span className="block truncate text-[12px] text-ink-3">{isDemo ? 'Sample data' : 'Private workspace'}</span>
          </span>
        </div>
      </div>

      <nav className="mt-6 px-3" aria-label="Primary">
        <p className="eyebrow px-2.5 pb-2">Workspace</p>
        <ul className="space-y-1">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <li key={to}>
              <NavLink
                to={path(to)}
                end={end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cx(
                    'group flex h-10 items-center gap-3 rounded-lg px-2.5 text-[14px] transition-colors',
                    isActive
                      ? 'bg-brand-soft font-semibold text-ink shadow-[inset_0_0_0_1px_var(--dm-brand-border)]'
                      : 'font-medium text-ink-2 hover:bg-hover hover:text-ink',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon className={cx('size-[18px] shrink-0', isActive ? 'text-brand-2' : 'text-ink-3')} />
                    <span className="flex-1 truncate">{label}</span>
                    {label === 'AI Intelligence' && (
                      <span className="rounded-md border border-brand-border bg-brand-soft px-1.5 py-0.5 text-[11.5px] font-semibold tracking-wide text-brand-2">
                        AI
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-6 px-3">
        <p className="eyebrow px-2.5 pb-2">Account</p>
        <NavLink
          to={path('/settings')}
          onClick={onNavigate}
          className={({ isActive }) =>
            cx(
              'flex h-10 items-center gap-3 rounded-lg px-2.5 text-[14px] transition-colors',
              isActive
                ? 'bg-brand-soft font-semibold text-ink shadow-[inset_0_0_0_1px_var(--dm-brand-border)]'
                : 'font-medium text-ink-2 hover:bg-hover hover:text-ink',
            )
          }
        >
          {({ isActive }) => (
            <>
              <Settings className={cx('size-[18px] shrink-0', isActive ? 'text-brand-2' : 'text-ink-3')} />
              <span>Settings</span>
            </>
          )}
        </NavLink>
      </div>

      <div className="mt-auto border-t border-line p-3">
        <Link
          to={path('/settings#profile')}
          onClick={onNavigate}
          className="group flex items-center gap-2.5 rounded-lg px-2 py-2 transition-colors hover:bg-hover"
          title="View profile and settings"
        >
          <Avatar name={account.full_name} size={32} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13.5px] font-semibold text-ink">{account.full_name}</p>
            <p className="truncate text-[12px] text-ink-3 capitalize">{account.role}</p>
          </div>
          <ChevronRight className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden="true" />
        </Link>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ topbar */

function GlobalSearch() {
  const { path, api: { getDeals } } = useConnection()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [deals, setDeals] = useState([])
  const [loading, setLoading] = useState(false)
  const inputRef = useRef(null)
  const wrapRef = useRef(null)
  const navigate = useNavigate()

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && open) {
        setOpen(false)
        return
      }
      const tag = document.activeElement?.tagName
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) {
        e.preventDefault()
        inputRef.current?.focus()
      }
    }
    const onClick = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onClick)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onClick)
    }
  }, [open])

  const load = async () => {
    if (loading) return
    setLoading(true)
    try {
      setDeals(await getDeals())
    } catch {
      setDeals((prev) => prev)
    } finally {
      setLoading(false)
    }
  }

  const trimmed = query.trim().toLowerCase()
  const results = trimmed
    ? deals
        .filter((d) => `${d.company} ${d.owner || ''} ${d.industry || ''}`.toLowerCase().includes(trimmed))
        .slice(0, 5)
    : deals.slice(0, 4)

  const submit = (e) => {
    e.preventDefault()
    setOpen(false)
    navigate(path(query.trim() ? `/deals?search=${encodeURIComponent(query.trim())}` : '/deals'))
  }

  return (
    <div ref={wrapRef} className="relative w-full max-w-sm">
      <form onSubmit={submit} role="search">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
          <input
            ref={inputRef}
            value={query}
            onFocus={() => {
              setOpen(true)
              load()
            }}
            onChange={(e) => {
              setQuery(e.target.value)
              setOpen(true)
            }}
            placeholder="Search deals, companies…"
            aria-label="Search deals"
            className="h-9 w-full rounded-lg border border-line bg-inset pr-14 pl-9 text-[13.5px] text-ink placeholder:text-ink-3 transition-colors hover:border-line-2 focus:border-brand focus:bg-panel focus:outline-none"
          />
          <kbd className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-[11.5px] text-ink-3">
            ⌘K
          </kbd>
        </div>
      </form>

      {open && (
        <div className="popover animate-fade-up absolute top-11 left-0 z-50 w-full overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
            <span className="eyebrow">{query ? 'Results' : 'Recently active'}</span>
            <span className="text-[12px] text-ink-3">{loading ? 'Loading…' : `${results.length} deals`}</span>
          </div>
          {results.length === 0 ? (
            <p className="px-3.5 py-5 text-[13px] text-ink-3">
              {loading ? 'Loading deals…' : 'No deals match that search.'}
            </p>
          ) : (
            <ul className="max-h-72 overflow-y-auto py-1">
              {results.map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false)
                      setQuery('')
                      navigate(path(`/deals/${d.id}`))
                    }}
                    className="row-hover flex w-full items-center gap-3 px-3.5 py-2.5 text-left"
                  >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-raised text-[11.5px] font-semibold text-ink-2">
                      {d.company.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium text-ink">{d.company}</span>
                      <span className="block truncate text-[12px] text-ink-3">
                        {d.stage} · {formatCompact(d.value)} · {formatRelative(d.lastInteractionAt)}
                      </span>
                    </span>
                    <Badge tone={statusTone(d.status)} dot>
                      {d.status}
                    </Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={submit}
            className="flex w-full items-center justify-between border-t border-line px-3.5 py-2.5 text-[12.5px] text-ink-2 transition-colors hover:bg-hover hover:text-ink"
          >
            <span>Search all deals</span>
            <span className="font-mono text-[11.5px] text-ink-3">↵</span>
          </button>
        </div>
      )}
    </div>
  )
}

function Notifications() {
  const { path } = useConnection()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    const onClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifications"
        aria-expanded={open}
        className="relative flex size-9 items-center justify-center rounded-lg border border-transparent text-ink-2 transition-colors hover:border-line hover:bg-hover hover:text-ink"
      >
        <Bell className="size-[18px]" />
      </button>
      {open && (
        <div className="popover animate-fade-up absolute right-0 z-50 mt-2 w-80 overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <span className="eyebrow">Notifications</span>
            <span className="text-[12px] text-ink-3">Not connected</span>
          </div>
          <div className="px-4 py-4">
            <p className="text-[14px] font-semibold text-ink">Alerts are not wired yet</p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-ink-3">
              Deal-risk and memory-sync alerts will appear here once the notifications endpoint ships. Current
              concerns and objections are available on AI Intelligence.
            </p>
            <Link
              to={path('/intelligence')}
              onClick={() => setOpen(false)}
              className="mt-3 inline-flex text-[13px] font-medium text-brand-2 hover:underline"
            >
              Open AI Intelligence →
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}

function UserMenu() {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const navigate = useNavigate()
  const { push } = useToast()
  const { account, isDemo, path, signOut } = useConnection()
  const [signingOut, setSigningOut] = useState(false)

  const leave = async () => {
    setSigningOut(true)
    try {
      await signOut()
    } catch (error) {
      push({ title: 'Sign-out failed', description: error.message, tone: 'error' })
      setSigningOut(false)
    }
  }

  useEffect(() => {
    if (!open) return
    const onClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Profile menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full border border-transparent p-0.5 transition-colors hover:border-line"
      >
        <Avatar name={account.full_name} size={31} />
      </button>
      {open && (
        <div className="popover animate-fade-up absolute right-0 z-50 mt-2 w-64 overflow-hidden">
          <div className="flex items-center gap-3 border-b border-line px-4 py-3.5">
            <Avatar name={account.full_name} size={36} />
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold text-ink">{account.full_name}</p>
              <p className="truncate text-[12px] text-ink-3">{account.email || account.workspace_name}</p>
            </div>
          </div>
          <div className="p-1.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                navigate(path('/settings'))
              }}
              className="row-hover flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] text-ink-2 hover:text-ink"
            >
              <Settings className="size-4" />
              Settings
            </button>
            {isDemo ? (
              <>
                <Link
                  to="/login"
                  onClick={() => setOpen(false)}
                  className="row-hover flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] text-ink-2 hover:text-ink"
                >
                  <LogIn className="size-4" aria-hidden="true" />
                  Sign in to live workspace
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    resetDemoData()
                    push({ title: 'Demo data reset', description: 'Sample deals restored.', tone: 'info' })
                    window.location.reload()
                  }}
                  className="row-hover flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] text-ink-2 hover:text-ink"
                >
                  <Database className="size-4" />
                  Reset demo data
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={signingOut}
                onClick={leave}
                className="row-hover flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13.5px] text-ink-2 hover:text-ink"
              >
                <LogOut className="size-4" aria-hidden="true" />
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Topbar({ onOpenMenu, onOpenAgent, title }) {
  const { account, path } = useConnection()
  const navigate = useNavigate()
  return (
    <header
      className="sticky top-0 z-40 border-b border-line backdrop-blur-md"
      style={{ backgroundColor: 'var(--dm-topbar-bg)' }}
    >
      <div className="flex h-16 items-center gap-2.5 px-4 lg:gap-3 lg:px-7">
        <button
          type="button"
          onClick={onOpenMenu}
          className="-ml-1 flex size-9 items-center justify-center rounded-lg text-ink-2 hover:bg-hover hover:text-ink lg:hidden"
          aria-label="Open navigation"
        >
          <Menu className="size-5" />
        </button>

        <div className="hidden min-w-0 items-center gap-2 lg:flex">
          <span className="truncate text-[13.5px] font-medium text-ink-3">{account.workspace_name}</span>
          <span className="text-line-2">/</span>
          <span className="truncate font-display text-[14px] font-semibold text-ink">{title}</span>
        </div>

        <div className="ml-auto flex flex-1 items-center justify-end gap-1.5 sm:gap-2 lg:flex-none">
          <div className="w-full max-w-[180px] sm:max-w-[260px] xl:max-w-[280px]">
            <GlobalSearch />
          </div>
          <button
            type="button"
            onClick={onOpenAgent}
            className="btn btn-accent h-9 shrink-0 px-2.5 sm:px-3"
            aria-label="Open Ask DealMind"
            title="Ask DealMind (⌘J)"
          >
            <Sparkles className="size-4" aria-hidden="true" />
            <span className="hidden md:inline">Ask DealMind</span>
            <kbd className="hidden rounded border border-brand-border/60 bg-panel/60 px-1 py-0.5 font-mono text-[10.5px] font-medium text-brand-2 xl:inline">
              ⌘J
            </kbd>
          </button>
          <button type="button" onClick={() => navigate(path('/deals?new=1'))} className="btn btn-soft hidden sm:inline-flex">
            <Plus className="size-4" />
            New deal
          </button>
          <ThemeDropdown />
          <Notifications />
          <UserMenu />
        </div>
      </div>
    </header>
  )
}

/* ------------------------------------------------------------------- shell */

function DemoBanner() {
  const { isDemo } = useConnection()

  if (!isDemo) return null

  return (
    <div className="border-b border-warn-border bg-warn-soft">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-4 py-2 lg:px-7">
        <span className="flex items-center gap-1.5 text-[13px] font-semibold text-warn-ink">
          <CircleAlert className="size-4" />
          Demo mode
        </span>
        <span className="text-[13px] text-ink-2">
          Deals, interactions, and AI answers use fictional sample data stored in this browser.
        </span>
        <Link to="/login" className="ml-auto inline-flex min-h-9 items-center text-[13px] font-semibold text-warn-ink underline underline-offset-4">
          Sign in to a workspace
        </Link>
      </div>
    </div>
  )
}

const TITLES = [
  { match: /^\/$/, title: 'Dashboard' },
  { match: /^\/deals\/[^/]+/, title: 'Deal details' },
  { match: /^\/deals/, title: 'Deals' },
  { match: /^\/intelligence/, title: 'AI Intelligence' },
  { match: /^\/settings/, title: 'Settings' },
]

export default function Shell() {
  const location = useLocation()
  const { isDemo } = useConnection()
  const [menuOpen, setMenuOpen] = useState(false)
  const [agentOpen, setAgentOpen] = useState(false)
  const [agentRequest, setAgentRequest] = useState(null)
  const pathname = isDemo ? location.pathname.slice('/demo'.length) || '/' : location.pathname
  const title = TITLES.find((t) => t.match.test(pathname))?.title ?? 'DealMind'
  const routeDealId = pathname.match(/^\/deals\/([^/]+)/)?.[1] ?? null

  const openAgent = useCallback((opts = {}) => {
    setAgentRequest({ ...opts, key: Date.now() })
    setAgentOpen(true)
  }, [])

  const closeAgent = useCallback(() => {
    setAgentOpen(false)
  }, [])

  const agentValue = useMemo(() => ({ openAgent, closeAgent }), [openAgent, closeAgent])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key.toLowerCase() === 'j' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setAgentOpen((v) => !v)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [menuOpen])

  useEffect(() => {
    setMenuOpen(false)
    if (!location.hash) window.scrollTo({ top: 0 })
  }, [location.pathname, location.hash])

  return (
    <AgentDrawerContext.Provider value={agentValue}>
      <div className="min-h-dvh lg:grid lg:grid-cols-[256px_1fr]">
        <aside className="sticky top-0 hidden h-dvh border-r border-line bg-surface lg:block">
          <SidebarContent />
        </aside>

        {menuOpen && (
          <div className="fixed inset-0 z-[60] lg:hidden">
            <div
              className="animate-fade-in fixed inset-0 backdrop-blur-[2px]"
              style={{ backgroundColor: 'var(--dm-scrim)' }}
              onClick={() => setMenuOpen(false)}
            />
            <div className="animate-fade-up absolute inset-y-0 left-0 w-[272px] border-r border-line-2 bg-surface">
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="absolute top-4 right-3 z-10 rounded-lg p-1.5 text-ink-3 hover:bg-hover hover:text-ink"
                aria-label="Close navigation"
              >
                <X className="size-4.5" />
              </button>
              <SidebarContent onNavigate={() => setMenuOpen(false)} />
            </div>
          </div>
        )}

        <div className="flex min-h-dvh min-w-0 flex-col bg-canvas">
          <Topbar onOpenMenu={() => setMenuOpen(true)} onOpenAgent={() => openAgent({ tab: 'ask' })} title={title} />
          <DemoBanner />
          <main className="hairline-grid min-w-0 flex-1 px-4 pt-6 pb-12 lg:px-7 lg:pt-7">
            <Outlet />
          </main>
          <footer className="border-t border-line bg-surface/60 px-4 py-3.5 lg:px-7">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-3">
              <span className="flex items-center gap-1.5 font-medium text-ink-2">
                <Command className="size-3.5" />
                DealMind
              </span>
              <span className="text-line-2">·</span>
              <span>Meeting briefings and answers cite recorded interactions. Verify before external use.</span>
            </div>
          </footer>
        </div>

        <AgentDrawer
          open={agentOpen}
          request={agentRequest}
          routeDealId={routeDealId}
          onClose={closeAgent}
        />
      </div>
    </AgentDrawerContext.Provider>
  )
}
