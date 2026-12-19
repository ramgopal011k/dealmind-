import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Bell,
  CircleAlert,
  Command,
  Database,
  LayoutDashboard,
  Menu,
  Plus,
  LogOut,
  Search,
  Settings,
  Sparkles,
  Users,
  X,
} from 'lucide-react'
import { cx, formatCompact, formatRelative, initials, statusTone } from '../lib/format'
import { useConnection } from '../lib/useConnection'
import { resetDemoData } from '../services/demo'
import { Avatar, Badge, useToast } from './primitives'

/* -------------------------------------------------------------------- logo */

function LogoMark({ size = 26 }) {
  return (
    <span
      className="relative inline-flex items-center justify-center rounded-[7px] border border-[#34317a] bg-[#12111f]"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" width={size * 0.62} height={size * 0.62} fill="none">
        <path
          d="M6 18V6h5.1c4 0 6.4 2.3 6.4 6s-2.4 6-6.4 6H6Z"
          stroke="#c9c6ff"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <path d="M20 6v12" stroke="#7b77ff" strokeWidth="1.9" strokeLinecap="round" />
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
      <div className="flex h-14 items-center px-3.5">
        <Link to={path('/')} onClick={onNavigate} className="group flex items-center gap-2.5 rounded-md">
          <LogoMark />
          <span className="text-[13.5px] font-semibold tracking-[-0.015em] text-ink">DealMind</span>
        </Link>
      </div>

      <div className="px-2.5">
        <div className="flex w-full items-center gap-2.5 rounded-lg border border-line bg-[#0e1013] px-2 py-1.5">
          <span className="flex size-6 items-center justify-center rounded-[5px] bg-[#1c1f26] text-[10px] font-semibold text-ink-2">
            {initials(account.workspace_name)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12px] font-medium text-ink">{account.workspace_name}</span>
            <span className="block truncate text-[10.5px] text-ink-3">{isDemo ? 'Sample data' : 'Private workspace'}</span>
          </span>
        </div>
      </div>

      <nav className="mt-5 px-2.5" aria-label="Primary">
        <p className="eyebrow px-2 pb-1.5">Workspace</p>
        <ul className="space-y-0.5">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <li key={to}>
              <NavLink
                to={path(to)}
                end={end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cx(
                    'group flex h-8 items-center gap-2.5 rounded-md px-2 text-[12.5px] transition-colors',
                    isActive
                      ? 'bg-[#191c21] font-medium text-ink'
                      : 'text-ink-2 hover:bg-[#121519] hover:text-ink',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon className={cx('size-[15px]', isActive ? 'text-brand-2' : 'text-ink-3')} />
                    <span className="flex-1">{label}</span>
                    {label === 'AI Intelligence' && (
                      <span className="rounded border border-[#33306b] bg-[#1b1a33] px-1 py-px text-[9px] font-semibold tracking-wide text-brand-2">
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

      <div className="mt-5 px-2.5">
        <p className="eyebrow px-2 pb-1.5">Account</p>
        <NavLink
          to={path('/settings')}
          onClick={onNavigate}
          className={({ isActive }) =>
            cx(
              'flex h-8 items-center gap-2.5 rounded-md px-2 text-[12.5px] transition-colors',
              isActive ? 'bg-[#191c21] font-medium text-ink' : 'text-ink-2 hover:bg-[#121519] hover:text-ink',
            )
          }
        >
          <Settings className="size-[15px] text-ink-3" />
          Settings
        </NavLink>
      </div>

      <div className="mt-auto space-y-2 p-2.5">
        <div className="flex items-center gap-2 rounded-lg px-1 py-1">
          <Avatar name={account.full_name} size={26} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11.5px] font-medium text-ink">{account.full_name}</p>
            <p className="truncate text-[10px] text-ink-3 capitalize">{account.role}</p>
          </div>
        </div>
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
  }, [])

  const load = async () => {
    if (deals.length || loading) return
    setLoading(true)
    try {
      setDeals(await getDeals())
    } catch {
      setDeals([])
    } finally {
      setLoading(false)
    }
  }

  const results = query.trim()
    ? deals
        .filter((d) => d.company.toLowerCase().includes(query.trim().toLowerCase()))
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
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" />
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
            onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
            placeholder="Search deals, companies…"
            aria-label="Search deals"
            className="h-8 w-full rounded-md border border-line bg-[#0e1013] pr-14 pl-8 text-[12px] text-ink placeholder:text-ink-3 transition-colors hover:border-line-2 focus:border-[#3b3a7a] focus:bg-[#101317] focus:outline-none"
          />
          <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-line bg-[#15181c] px-1 py-px font-mono text-[9.5px] text-ink-3">
            ⌘K
          </kbd>
        </div>
      </form>

      {open && (
        <div className="animate-fade-up absolute top-10 left-0 z-50 w-full overflow-hidden rounded-lg border border-line-2 bg-[#101215] shadow-[0_30px_80px_-30px_rgba(0,0,0,1)]">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <span className="eyebrow">{query ? 'Results' : 'Recently active'}</span>
            <span className="text-[10px] text-ink-3">{loading ? 'Loading…' : `${results.length} deals`}</span>
          </div>
          {results.length === 0 ? (
            <p className="px-3 py-4 text-[12px] text-ink-3">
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
                    className="row-hover flex w-full items-center gap-2.5 px-3 py-2 text-left"
                  >
                    <span className="flex size-6 items-center justify-center rounded border border-line bg-[#161a1f] text-[9.5px] font-semibold text-ink-2">
                      {d.company.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] text-ink">{d.company}</span>
                      <span className="block truncate text-[10.5px] text-ink-3">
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
            className="flex w-full items-center justify-between border-t border-line px-3 py-2 text-[11px] text-ink-3 transition-colors hover:bg-[#14171b] hover:text-ink-2"
          >
            <span>Search all deals</span>
            <span className="font-mono text-[10px]">↵</span>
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
    const onClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifications"
        aria-expanded={open}
        className="relative flex size-8 items-center justify-center rounded-md border border-transparent text-ink-2 transition-colors hover:border-line hover:bg-[#14171b] hover:text-ink"
      >
        <Bell className="size-4" />
        <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-brand" />
      </button>
      {open && (
        <div className="animate-fade-up absolute right-0 z-50 mt-2 w-72 overflow-hidden rounded-lg border border-line-2 bg-[#101215] shadow-[0_30px_80px_-30px_rgba(0,0,0,1)]">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <span className="eyebrow">Notifications</span>
            <span className="text-[10px] text-ink-3">Not connected</span>
          </div>
          <div className="px-3 py-4">
            <p className="text-[12px] font-medium text-ink">Alerts are not wired to the backend yet</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-ink-3">
              Deal-risk and memory-sync alerts will appear here once the notifications endpoint ships. Deal
              signals are available today on the dashboard.
            </p>
            <Link
              to={path('/intelligence')}
              onClick={() => setOpen(false)}
              className="mt-3 inline-flex text-[11.5px] font-medium text-brand-2 hover:underline"
            >
              View pipeline signals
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
    const onClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Account menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-md border border-transparent p-0.5 transition-colors hover:border-line"
      >
        <Avatar name={account.full_name} size={27} />
      </button>
      {open && (
        <div className="animate-fade-up absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-lg border border-line-2 bg-[#101215] shadow-[0_30px_80px_-30px_rgba(0,0,0,1)]">
          <div className="flex items-center gap-2.5 border-b border-line px-3 py-3">
            <Avatar name={account.full_name} size={32} />
            <div className="min-w-0">
              <p className="truncate text-[12px] font-medium text-ink">{account.full_name}</p>
              <p className="truncate text-[10.5px] text-ink-3">{account.email || account.workspace_name}</p>
            </div>
          </div>
          <div className="p-1">
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                navigate(path('/settings'))
              }}
              className="row-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[12px] text-ink-2 hover:text-ink"
            >
              <Settings className="size-3.5" />
              Workspace settings
            </button>
            {isDemo ? (
              <button
                type="button"
                onClick={() => {
                  resetDemoData()
                  push({ title: 'Demo data reset', description: 'Sample deals restored.', tone: 'info' })
                  window.location.reload()
                }}
                className="row-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[12px] text-ink-2 hover:text-ink"
              >
                <Database className="size-3.5" />
                Reset demo data
              </button>
            ) : (
              <button type="button" disabled={signingOut} onClick={leave} className="row-hover flex min-h-11 w-full items-center gap-2 rounded px-2 text-left text-[12px] text-ink-2 hover:text-ink">
                <LogOut className="size-3.5" aria-hidden="true" />
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Topbar({ onOpenMenu, title }) {
  const { account, path } = useConnection()
  const navigate = useNavigate()
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-[#08090a]/85 backdrop-blur-md">
      <div className="flex h-14 items-center gap-3 px-4 lg:px-6">
        <button
          type="button"
          onClick={onOpenMenu}
          className="-ml-1 flex size-8 items-center justify-center rounded-md text-ink-2 hover:bg-[#14171b] hover:text-ink lg:hidden"
          aria-label="Open navigation"
        >
          <Menu className="size-4.5" />
        </button>

        <div className="hidden min-w-0 items-center gap-2 lg:flex">
          <span className="truncate text-[12.5px] font-medium text-ink-2">{account.workspace_name}</span>
          <span className="text-ink-3">/</span>
          <span className="truncate text-[12.5px] font-medium text-ink">{title}</span>
        </div>

        <div className="ml-auto flex flex-1 items-center justify-end gap-2 lg:flex-none">
          <div className="w-full max-w-[220px] sm:max-w-sm">
            <GlobalSearch />
          </div>
          <button type="button" onClick={() => navigate(path('/deals?new=1'))} className="btn btn-soft hidden sm:inline-flex">
            <Plus className="size-3.5" />
            New deal
          </button>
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
    <div className="border-b border-[#4a3a17] bg-[#1c1709]">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2 lg:px-6">
        <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#f7c46c]">
          <CircleAlert className="size-3.5" />
          Demo mode
        </span>
        <span className="text-[11.5px] text-[#c9ab74]">
          Deals, interactions, and example AI answers use fictional data saved in this browser.
        </span>
        <Link to="/login" className="ml-auto inline-flex min-h-11 items-center text-[11px] font-medium text-[#f7c46c] underline">Sign in to a workspace</Link>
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
  const pathname = isDemo ? location.pathname.slice('/demo'.length) || '/' : location.pathname
  const title = TITLES.find((t) => t.match.test(pathname))?.title ?? 'DealMind'

  useEffect(() => {
    setMenuOpen(false)
    window.scrollTo({ top: 0 })
  }, [location.pathname])

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[236px_1fr]">
      <aside className="sticky top-0 hidden h-dvh border-r border-line bg-[#0a0b0d] lg:block">
        <SidebarContent />
      </aside>

      {menuOpen && (
        <div className="fixed inset-0 z-[60] lg:hidden">
          <div className="animate-fade-in absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={() => setMenuOpen(false)} />
          <div className="animate-fade-up absolute inset-y-0 left-0 w-[260px] border-r border-line-2 bg-[#0a0b0d]">
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              className="absolute top-3.5 right-2.5 z-10 rounded-md p-1 text-ink-3 hover:bg-[#16191d] hover:text-ink"
              aria-label="Close navigation"
            >
              <X className="size-4" />
            </button>
            <SidebarContent onNavigate={() => setMenuOpen(false)} />
          </div>
        </div>
      )}

      <div className="flex min-h-dvh min-w-0 flex-col">
        <Topbar onOpenMenu={() => setMenuOpen(true)} title={title} />
        <DemoBanner />
        <main className="min-w-0 flex-1 px-4 pt-5 pb-10 lg:px-6 lg:pt-6">
          <Outlet />
        </main>
        <footer className="border-t border-line px-4 py-3 lg:px-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-ink-3">
            <span className="flex items-center gap-1.5">
              <Command className="size-3" />
              DealMind · hackathon build
            </span>
            <span className="text-[#2b3138]">·</span>
            <span>Interactions, objections and briefings are AI-assisted. Verify before external use.</span>
          </div>
        </footer>
      </div>
    </div>
  )
}
