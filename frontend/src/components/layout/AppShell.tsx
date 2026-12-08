import { useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { Menu } from 'lucide-react'
import { getRouteMeta } from '../../routes/routeConfig'
import type { HealthResponse, ModuleDescriptor } from '../../types/api'
import type { WsConnectionState } from '../../api/wsClient'
import { StatusBadge } from '../common/StatusBadge'
import { Sidebar } from './Sidebar'

interface AppShellProps {
  modules: ModuleDescriptor[]
  health: HealthResponse | null
  healthError: string | null
  wsState: WsConnectionState
  onPingWs: () => void
  children: ReactNode
}

export function AppShell({
  modules,
  health,
  healthError,
  wsState,
  onPingWs,
  children,
}: AppShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const location = useLocation()
  const activeRouteMeta = getRouteMeta(location.pathname)

  useEffect(() => {
    document.title = activeRouteMeta.title
  }, [activeRouteMeta.title])

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to simulation workspace
      </a>

      <Sidebar
        modules={modules}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="menu-toggle"
              onClick={() => setSidebarOpen((prev) => !prev)}
              aria-label="Toggle navigation menu"
              aria-expanded={sidebarOpen}
            >
              <Menu size={16} /> Menu
            </button>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: '0.96rem',
                  fontWeight: 700,
                  color: 'var(--navy-primary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {activeRouteMeta.label}
              </div>
              <div
                style={{
                  fontSize: '0.74rem',
                  color: 'var(--text-secondary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {activeRouteMeta.subtitle}
              </div>
            </div>
          </div>

          <div className="topbar-status-group">
            {health ? (
              <>
                <StatusBadge tone={health.status === 'ok' ? 'ok' : 'error'}>
                  API: {health.status}
                </StatusBadge>
                <StatusBadge tone={health.db_status === 'ok' ? 'info' : 'error'}>
                  SQLite: {health.db_status}
                </StatusBadge>
              </>
            ) : (
              <StatusBadge tone="error">
                API: {healthError ?? 'Checking...'}
              </StatusBadge>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '0.28rem 0.65rem', fontSize: '0.75rem' }}
              onClick={onPingWs}
            >
              WS: {wsState}
            </button>
          </div>
        </header>

        <main id="main-content" className="content-container">
          {children}
        </main>

        <footer className="app-footer">
          <span>
            RAILCORE INDIA — Computer Organization &amp; Architecture (COA) Ticketing Server Simulation
          </span>
          <span>
            Illustrative railway network &amp; synthetic server traces — not live Indian Railways operations.
          </span>
        </footer>
      </div>
    </div>
  )
}
