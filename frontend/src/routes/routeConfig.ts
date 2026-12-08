export type NavGroup = 'Command Workspace' | 'Six COA Modules' | 'Workloads & Persistence'

export interface RouteMeta {
  path: string
  label: string
  title: string
  subtitle: string
  group: NavGroup
  moduleId?: string
  badgeText?: string
}

export const APP_ROUTES: RouteMeta[] = [
  {
    path: '/',
    label: 'Overview Dashboard',
    title: 'RAILCORE INDIA — Overview Dashboard',
    subtitle: 'Unified COA simulation command centre & railway telemetry',
    group: 'Command Workspace',
    badgeText: 'Home',
  },
  {
    path: '/network',
    label: 'India Railway Network',
    title: 'India Railway Network — RAILCORE INDIA',
    subtitle: '20 connected hubs across 6 regional corridors (illustrative simulation)',
    group: 'Command Workspace',
    badgeText: '20 Hubs',
  },
  {
    path: '/cache',
    label: 'Cache Memory Lab',
    title: 'Cache Memory Lab — RAILCORE INDIA',
    subtitle: 'Private L1, shared L2 & RAM hierarchy simulator (Module 1)',
    group: 'Six COA Modules',
    moduleId: 'cache',
  },
  {
    path: '/virtual-memory',
    label: 'Virtual Memory Lab',
    title: 'Virtual Memory & TLB Lab — RAILCORE INDIA',
    subtitle: '32-bit VA → PA translation, TLB & page fault simulator (Module 2)',
    group: 'Six COA Modules',
    moduleId: 'virtual_memory',
  },
  {
    path: '/arithmetic',
    label: 'IEEE 754 Arithmetic',
    title: 'IEEE 754 Fare Arithmetic Lab — RAILCORE INDIA',
    subtitle: 'Binary32 precision, drift vs Decimal & special values (Module 3)',
    group: 'Six COA Modules',
    moduleId: 'floating_point',
  },
  {
    path: '/io',
    label: 'I/O & DMA Interfacing',
    title: 'I/O & DMA Interfacing Lab — RAILCORE INDIA',
    subtitle: 'Programmed I/O, Interrupt I/O, Cycle-Stealing & Burst DMA (Module 4)',
    group: 'Six COA Modules',
    moduleId: 'io_controller',
  },
  {
    path: '/parallel',
    label: 'Parallel Processing',
    title: 'Parallel Processing Lab — RAILCORE INDIA',
    subtitle: '1/2/4/8-core private L1 coherence & Amdahl speedup (Module 5)',
    group: 'Six COA Modules',
    moduleId: 'parallel',
  },
  {
    path: '/analytics',
    label: 'Performance Analytics',
    title: 'Performance Analytics — RAILCORE INDIA',
    subtitle: 'Unified runner, 8 comparative sweeps & SQLite comparison (Module 6)',
    group: 'Six COA Modules',
    moduleId: 'metrics',
  },
  {
    path: '/workload',
    label: 'Workload Generator',
    title: 'Workload Generator — RAILCORE INDIA',
    subtitle: 'Deterministic Normal & Peak Zipf 2,000-train trace builder',
    group: 'Workloads & Persistence',
    badgeText: 'Zipf',
  },
  {
    path: '/experiments',
    label: 'Experiments & Results',
    title: 'Experiments & Results — RAILCORE INDIA',
    subtitle: 'Persisted SQLite experiment repository, CSV exports & reports',
    group: 'Workloads & Persistence',
    badgeText: 'SQLite',
  },
  {
    path: '/about',
    label: 'About Project',
    title: 'About RAILCORE INDIA — COA Architecture Lab',
    subtitle: 'System architecture, simulation assumptions & reconciled route map',
    group: 'Workloads & Persistence',
    badgeText: 'Docs',
  },
]

export function getRouteMeta(pathname: string): RouteMeta {
  return (
    APP_ROUTES.find((r) => r.path === pathname) ?? {
      path: pathname,
      label: 'Page Not Found',
      title: '404 Not Found — RAILCORE INDIA',
      subtitle: 'Requested simulation view does not exist',
      group: 'Command Workspace',
    }
  )
}
