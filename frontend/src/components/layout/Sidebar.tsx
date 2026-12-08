import { useEffect } from 'react'
import { NavLink } from 'react-router-dom'
import {
  Activity,
  ArrowRightLeft,
  BarChart3,
  Calculator,
  Cpu,
  Database,
  FolderArchive,
  Info,
  Layers,
  LayoutDashboard,
  MapPin,
  TrainFront,
  X,
} from 'lucide-react'
import { APP_ROUTES, type NavGroup, type RouteMeta } from '../../routes/routeConfig'
import type { ModuleDescriptor } from '../../types/api'
import { StatusBadge } from '../common/StatusBadge'

interface SidebarProps {
  modules: ModuleDescriptor[]
  isOpen: boolean
  onClose: () => void
}

function getRouteIcon(path: string) {
  switch (path) {
    case '/':
      return <LayoutDashboard size={15} />
    case '/network':
      return <MapPin size={15} />
    case '/cache':
      return <Database size={15} />
    case '/virtual-memory':
      return <Layers size={15} />
    case '/arithmetic':
      return <Calculator size={15} />
    case '/io':
      return <ArrowRightLeft size={15} />
    case '/parallel':
      return <Cpu size={15} />
    case '/analytics':
      return <BarChart3 size={15} />
    case '/workload':
      return <Activity size={15} />
    case '/experiments':
      return <FolderArchive size={15} />
    default:
      return <Info size={15} />
  }
}

const GROUPS: NavGroup[] = ['Command Workspace', 'Six COA Modules', 'Workloads & Persistence']

export function Sidebar({ modules, isOpen, onClose }: SidebarProps) {
  const modulesById = new Map(modules.map((m) => [m.id, m]))

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, onClose])

  const renderBadge = (route: RouteMeta) => {
    if (route.moduleId) {
      const mod = modulesById.get(route.moduleId)
      const implemented = mod ? mod.implemented : true
      return (
        <StatusBadge tone={implemented ? 'ok' : 'pending'}>
          {implemented ? 'Ready' : `P${mod?.phase ?? ''}`}
        </StatusBadge>
      )
    }
    if (route.badgeText) {
      return <StatusBadge tone="info">{route.badgeText}</StatusBadge>
    }
    return null
  }

  return (
    <>
      <div
        className={`sidebar-backdrop ${isOpen ? 'open' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className={`sidebar ${isOpen ? 'open' : ''}`} aria-label="Primary Navigation">
        <div className="sidebar-brand" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
            <div className="brand-mark" aria-hidden="true">
              <TrainFront size={20} />
            </div>
            <div>
              <div className="brand-title">RAILCORE INDIA</div>
              <div className="brand-subtitle">COA Ticketing Server Lab</div>
            </div>
          </div>
          <button
            type="button"
            className="menu-toggle"
            onClick={onClose}
            aria-label="Close navigation drawer"
            style={{ padding: '0.28rem 0.4rem' }}
          >
            <X size={15} />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Application routes">
          {GROUPS.map((groupName) => {
            const routes = APP_ROUTES.filter((r) => r.group === groupName)
            return (
              <div key={groupName}>
                <div className="nav-group-label">{groupName}</div>
                <div className="nav-list">
                  {routes.map((route) => (
                    <NavLink
                      key={route.path}
                      to={route.path}
                      end={route.path === '/'}
                      onClick={onClose}
                      className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                    >
                      <span className="nav-item-label">
                        {getRouteIcon(route.path)}
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {route.label}
                        </span>
                      </span>
                      {renderBadge(route)}
                    </NavLink>
                  ))}
                </div>
              </div>
            )
          })}
        </nav>

        <div
          style={{
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: '0.75rem',
            fontSize: '0.72rem',
            color: 'var(--text-muted)',
            lineHeight: 1.45,
          }}
        >
          Python COA simulation outputs • Not connected to live railway operations.
        </div>
      </aside>
    </>
  )
}
