import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import {
  Activity,
  Boxes,
  LayoutDashboard,
  Layers3,
  ListChecks,
  LogOut,
  Network,
  Settings2,
  ShieldCheck,
} from 'lucide-react'
import { client as createClient } from '../common/client.ts'
import { message } from '../common/index.ts'
import type { Snapshot } from '../common/index.ts'
import { AccessPage, Login } from './accounts.tsx'
import { NetworkPage, SettingsPage } from './config.tsx'
import { addSample, isUnauthorized, sampledEvery } from './model.ts'
import type { Point } from './model.ts'
import { CreateDialog, ServerPage, TemplatePage, TemplatesPage } from './servers.tsx'
import { EventsPage, JobPage, JobsPage, Overview } from './telemetry.tsx'
import { proxyText } from './proxy.tsx'
import { ThemeToggle } from './ThemeToggle.tsx'
import { Badge, Failure, Loading, useTask, useWorkspace, Workspace } from './ui.tsx'
import './style.css'

const History = createContext<Point[]>([])
const client = createClient()
const navItems = [
  ['/', 'Overview', LayoutDashboard],
  ['/templates', 'Templates', Boxes],
  ['/jobs', 'Jobs', ListChecks],
  ['/events', 'Events', Activity],
  ['/network', 'Network', Network],
  ['/settings', 'Config', Settings2],
  ['/access', 'Access', ShieldCheck],
] as const

function Shell() {
  const { snapshot, client, expire } = useWorkspace()
  const task = useTask()
  return (
    <>
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault()
          document.getElementById('main')?.focus()
        }}
      >
        Skip to content
      </a>
      <header className="topbar">
        <div className="header-inner">
          <Link to="/" className="brand">
            <span className="brand-mark">
              <Layers3 />
            </span>
            ownhost
          </Link>
          <nav className="main-nav" aria-label="Main navigation">
            {navItems.map(([to, label, Icon]) => (
              <Link key={to} to={to} activeOptions={{ exact: to === '/', includeSearch: false }}>
                <Icon />
                {label}
              </Link>
            ))}
          </nav>
          <div className="header-controls">
            <ThemeToggle />
            <Link to="/network" className="proxy-link">
              <Badge state={snapshot.host.proxy}>{proxyText[snapshot.host.proxy]}</Badge>
            </Link>
            <button
              className="icon-button"
              type="button"
              title="Sign out"
              aria-label="Sign out"
              disabled={task.pending}
              onClick={() =>
                void task.run(async () => {
                  await client.call('sessions.revoke', { id: 'current' })
                  expire()
                })
              }
            >
              <LogOut />
            </button>
          </div>
        </div>
        <Failure>{task.error}</Failure>
      </header>
      <main id="main" className="workspace" tabIndex={-1}>
        <Outlet />
      </main>
    </>
  )
}

function Missing() {
  return (
    <section className="panel panel-body">
      <h1>Page not found</h1>
      <Link to="/">Return to overview</Link>
    </section>
  )
}

const root = createRootRoute({ component: Shell, notFoundComponent: Missing })
const home = createRoute({
  getParentRoute: () => root,
  path: '/',
  validateSearch: (search: Record<string, unknown>) => ({ create: search.create === true || undefined }),
  component: function OverviewRoute() {
    const { create } = home.useSearch()
    const navigate = home.useNavigate()
    return (
      <>
        <Overview points={useContext(History)} />
        {create && (
          <CreateDialog resource="servers" onClose={() => void navigate({ search: {}, replace: true })} />
        )}
      </>
    )
  },
})
const templates = createRoute({ getParentRoute: () => root, path: '/templates', component: TemplatesPage })
function resourceSearch(search: Record<string, unknown>) {
  return {
    tab: typeof search.tab === 'string' ? search.tab : undefined,
    path: typeof search.path === 'string' ? search.path : undefined,
  }
}
const server = createRoute({
  getParentRoute: () => root,
  path: '/server/$id',
  validateSearch: resourceSearch,
  component: () => <ServerPage {...server.useParams()} {...server.useSearch()} />,
})
const template = createRoute({
  getParentRoute: () => root,
  path: '/template/$id',
  validateSearch: resourceSearch,
  component: () => <TemplatePage {...template.useParams()} {...template.useSearch()} />,
})
const jobs = createRoute({ getParentRoute: () => root, path: '/jobs', component: JobsPage })
const job = createRoute({
  getParentRoute: () => root,
  path: '/jobs/$id',
  component: () => <JobPage key={job.useParams().id} {...job.useParams()} />,
})
const events = createRoute({
  getParentRoute: () => root,
  path: '/events',
  validateSearch: ({ level, server }: Record<string, unknown>) => ({
    level: level === 'info' || level === 'warn' || level === 'error' ? level : undefined,
    server: typeof server === 'string' && server ? server : undefined,
  }),
  component: () => <EventsPage {...events.useSearch()} />,
})
const network = createRoute({ getParentRoute: () => root, path: '/network', component: NetworkPage })
const settings = createRoute({
  getParentRoute: () => root,
  path: '/settings',
  validateSearch: (search: Record<string, unknown>) => ({
    tab: search.tab === 'proxy' || search.tab === 'java' ? search.tab : undefined,
  }),
  component: () => <SettingsPage tab={settings.useSearch().tab} />,
})
const access = createRoute({ getParentRoute: () => root, path: '/access', component: AccessPage })
const router = createRouter({
  routeTree: root.addChildren([
    home,
    server,
    templates,
    template,
    jobs,
    job,
    events,
    network,
    settings,
    access,
  ]),
  history: createHashHistory(),
  scrollRestoration: true,
})

function App() {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [points, setPoints] = useState<Point[]>([])
  const [session, setSession] = useState<'unknown' | 'active' | 'signed-out'>('unknown')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>()
  const pending = useRef(false)
  const again = useRef(false)
  const generation = useRef(0)
  const expire = useCallback(() => {
    generation.current++
    pending.current = false
    again.current = false
    setSnapshot(undefined)
    setPoints([])
    setSession('signed-out')
    setError('')
    setNotice(undefined)
  }, [])
  const refresh = useCallback(
    function refresh() {
      if (pending.current) {
        again.current = true
        return
      }
      pending.current = true
      const request = generation.current
      void client
        .overview()
        .then(
          (data) => {
            if (request !== generation.current) return
            setSnapshot(data)
            const now = Date.now()
            setPoints((points) => addSample(points, data.host, now))
            setSession('active')
            setError('')
          },
          (error) => {
            if (request !== generation.current) return
            if (isUnauthorized(error)) expire()
            else setError(message(error))
          },
        )
        .finally(() => {
          if (request !== generation.current) return
          pending.current = false
          if (again.current) {
            again.current = false
            refresh()
          }
        })
    },
    [expire],
  )
  const notify = useCallback((text: string, error?: boolean) => setNotice({ text, error }), [])
  useEffect(refresh, [refresh])
  useEffect(() => {
    if (session !== 'active') return
    const interval = window.setInterval(refresh, sampledEvery)
    const reconnect = () => refresh()
    window.addEventListener('online', reconnect)
    const stop = client.stream(
      (event) => {
        if (event.type === 'change') refresh()
      },
      (error) => {
        if (isUnauthorized(error)) expire()
        else refresh()
      },
    )
    return () => {
      stop()
      window.clearInterval(interval)
      window.removeEventListener('online', reconnect)
    }
  }, [expire, refresh, session])
  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(undefined), 5500)
    return () => window.clearTimeout(timeout)
  }, [notice])
  const workspace = useMemo(
    () => snapshot && { snapshot, client, expire, refresh, notify },
    [snapshot, expire, refresh, notify],
  )
  if (session === 'signed-out')
    return (
      <Login
        client={client}
        onLogin={() => {
          setSession('unknown')
          refresh()
        }}
      />
    )
  if (!workspace)
    return (
      <main className="auth-page">
        <div className="auth-card panel">
          <ThemeToggle />
          <h1>Ownhost</h1>
          {error ? (
            <>
              <Failure>{error}</Failure>
              <button onClick={refresh}>Try again</button>
            </>
          ) : (
            <Loading />
          )}
        </div>
      </main>
    )
  return (
    <Workspace.Provider value={workspace}>
      <History.Provider value={points}>
        {error && (
          <div className="connection-banner" role="alert">
            Connection interrupted. Showing the last received state. <button onClick={refresh}>Retry</button>
          </div>
        )}
        <RouterProvider router={router} />
        {notice && (
          <div className={`toast ${notice.error ? 'failure' : ''}`} role="status">
            {notice.text}
            <button className="text-button" aria-label="Dismiss message" onClick={() => setNotice(undefined)}>
              ×
            </button>
          </div>
        )}
      </History.Provider>
    </Workspace.Provider>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
