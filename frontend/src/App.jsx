import { useEffect, useMemo, useState } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import Shell from './components/Shell'
import ErrorBoundary from './components/ErrorBoundary'
import { InteractionViewerProvider } from './components/Quote'
import { ToastProvider } from './components/primitives'
import { SessionContext, WorkspaceContext, useConnection, useSession } from './lib/useConnection'
import { ThemeProvider } from './lib/useTheme'
import { useAsync } from './lib/useAsync'
import { API_BASE, apiConfigError, apiConfigured, authConfigured, getAccount, signOut, subscribeSession, workspaceApi } from './services/api'
import { demo } from './services/demo'
import Today from './pages/Today'
import Deals from './pages/Deals'
import DealDetail from './pages/DealDetail'
import Portfolio from './pages/Portfolio'
import Settings from './pages/Settings'
import NotFound from './pages/NotFound'
import Landing from './pages/Landing'
import Login, { AuthFrame, ResetPassword } from './pages/Login'

const demoWorkspace = {
  mode: 'demo',
  isDemo: true,
  account: { workspace_name: 'Sample workspace', workspace_timezone: 'Asia/Kolkata', full_name: 'Demo User', email: '', role: 'owner' },
  path: (suffix) => suffix === '/' ? '/demo' : `/demo${suffix}`,
  api: {
    getDashboard: demo.dashboard,
    getDeals: demo.listDeals,
    getDeal: demo.getDeal,
    createDeal: demo.createDeal,
    updateDeal: demo.updateDeal,
    updateConcern: demo.updateConcern,
    updateObjection: demo.updateObjection,
    updateCommitment: demo.updateCommitment,
    updateWorkspaceTimezone: demo.updateWorkspaceTimezone,
    addInteraction: demo.addInteraction,
    getDealDiff: demo.getDealDiff,
    uploadTranscript: demo.uploadTranscript,
    getBrief: demo.getBrief,
    generateBriefing: demo.briefing,
    askDealMind: demo.ask,
    getIntelligence: demo.intelligence,
    getNudges: demo.getNudges,
    getContacts: demo.listContacts,
    createContact: demo.createContact,
    updateContact: demo.updateContact,
    getDealContacts: demo.listDealContacts,
    linkDealContact: demo.linkDealContact,
    unlinkDealContact: demo.unlinkDealContact,
  },
}

function DemoWorkspace() {
  return <WorkspaceContext.Provider value={demoWorkspace}><Shell /></WorkspaceContext.Provider>
}

function AccountRoutes() {
  const [state, setState] = useState(() => ({
    ready: !authConfigured,
    session: null,
    recovery: false,
  }))
  useEffect(() => subscribeSession((session, event) => {
    setState((last) => ({
      ready: true,
      session,
      recovery: Boolean(session && (
        event === 'PASSWORD_RECOVERY' || (last.recovery && last.session?.user.id === session.user.id)
      )),
    }))
  }), [])
  return <SessionContext.Provider value={state}><Outlet /></SessionContext.Provider>
}

function PrivateWorkspace() {
  const { ready, session } = useSession()
  const location = useLocation()
  const userId = session?.user.id
  const profile = useAsync(() => userId ? getAccount(userId) : null, [userId])
  const [timezoneOverride, setTimezoneOverride] = useState(null)
  const effectiveTimezone =
    userId && timezoneOverride?.userId === userId ? timezoneOverride.timezone : null
  const workspace = useMemo(() => profile.data?.id === userId && profile.data ? {
    mode: 'live',
    isDemo: false,
    account: effectiveTimezone
      ? { ...profile.data, workspace_timezone: effectiveTimezone }
      : profile.data,
    path: (suffix) => suffix,
    api: workspaceApi(userId),
    baseUrl: API_BASE,
    retry: async () => {
      const next = await getAccount(userId)
      if (next?.workspace_timezone) {
        setTimezoneOverride({ userId, timezone: next.workspace_timezone })
      }
      return next
    },
    signOut,
  } : null, [profile.data, userId, effectiveTimezone])
  const [signOutError, setSignOutError] = useState('')

  if (!apiConfigured) {
    return (
      <AuthFrame title="API not configured" description={apiConfigError}>
        <p className="mt-4 text-[13.5px] leading-relaxed text-ink-3">
          Configure <code className="font-mono text-ink">VITE_API_BASE_URL</code> in your build environment and redeploy.
        </p>
      </AuthFrame>
    )
  }
  if (ready && !session) {
    if (location.pathname === '/') {
      return <Landing />
    }
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  }
  if (userId && profile.status === 'error') {
    return (
      <AuthFrame title="Workspace unavailable" description={profile.error.message}>
        <div className="mt-5 flex flex-wrap gap-3">
          <button className="btn btn-primary min-h-11" type="button" onClick={profile.reload}>Try again</button>
          <button className="btn btn-soft min-h-11" type="button" onClick={() => {
            signOut().catch((error) => setSignOutError(error.message))
          }}>Sign out</button>
        </div>
        {signOutError && <p role="alert" className="mt-3 text-sm text-bad-ink">{signOutError}</p>}
      </AuthFrame>
    )
  }
  if (!workspace) return <AuthFrame title="Opening workspace" description="Checking your workspace access." />
  return (
    <WorkspaceContext.Provider key={`${userId}:${workspace.account.workspace_id}`} value={workspace}>
      <Shell />
    </WorkspaceContext.Provider>
  )
}

function RedirectToPortfolio() {
  const { path } = useConnection()
  return <Navigate to={path('/portfolio')} replace />
}

function workspaceRoutes() {
  return (
    <>
      <Route index element={<Today />} />
      <Route path="deals" element={<Deals />} />
      <Route path="deals/:id" element={<DealDetail />} />
      <Route path="portfolio" element={<Portfolio />} />
      <Route path="intelligence" element={<RedirectToPortfolio />} />
      <Route path="settings" element={<Settings />} />
      <Route path="*" element={<NotFound />} />
    </>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <ErrorBoundary>
        <BrowserRouter>
          <ToastProvider>
            <InteractionViewerProvider>
              <Routes>
                <Route path="demo" element={<DemoWorkspace />}>{workspaceRoutes()}</Route>
                <Route element={<AccountRoutes />}>
                  <Route path="login" element={<Login key="signin" initialMode="signin" />} />
                  <Route path="signup" element={<Login key="signup" initialMode="signup" />} />
                  <Route path="reset-password" element={<ResetPassword />} />
                  <Route element={<PrivateWorkspace />}>{workspaceRoutes()}</Route>
                </Route>
              </Routes>
            </InteractionViewerProvider>
          </ToastProvider>
        </BrowserRouter>
      </ErrorBoundary>
    </ThemeProvider>
  )
}
