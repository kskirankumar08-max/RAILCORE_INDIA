import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Route, Routes } from 'react-router-dom'
import { apiClient } from './api/client'
import { SimulationWebSocketClient, type WsConnectionState } from './api/wsClient'
import { AppShell } from './components/layout/AppShell'
import type { HealthResponse, MetaResponse } from './types/api'

const CommandOverviewPage = lazy(() =>
  import('./pages/CommandOverviewPage').then((m) => ({ default: m.CommandOverviewPage })),
)
const IndiaNetworkPage = lazy(() =>
  import('./pages/IndiaNetworkPage').then((m) => ({ default: m.IndiaNetworkPage })),
)
const CacheMemoryLabPage = lazy(() =>
  import('./features/cache-hierarchy/CacheMemoryLabPage').then((m) => ({
    default: m.CacheMemoryLabPage,
  })),
)
const VirtualMemoryLabPage = lazy(() =>
  import('./features/virtual-memory/VirtualMemoryLabPage').then((m) => ({
    default: m.VirtualMemoryLabPage,
  })),
)
const IEEE754FareLabPage = lazy(() =>
  import('./features/floating-point/IEEE754FareLabPage').then((m) => ({
    default: m.IEEE754FareLabPage,
  })),
)
const IOInterfacingLabPage = lazy(() =>
  import('./features/io-interfacing/IOInterfacingLabPage').then((m) => ({
    default: m.IOInterfacingLabPage,
  })),
)
const ParallelProcessingLabPage = lazy(() =>
  import('./features/parallel-cores/ParallelProcessingLabPage').then((m) => ({
    default: m.ParallelProcessingLabPage,
  })),
)
const PerformanceAnalyticsPage = lazy(() =>
  import('./features/analytics-history/PerformanceAnalyticsPage').then((m) => ({
    default: m.PerformanceAnalyticsPage,
  })),
)
const WorkloadGeneratorPage = lazy(() =>
  import('./pages/WorkloadGeneratorPage').then((m) => ({ default: m.WorkloadGeneratorPage })),
)
const ExperimentsPage = lazy(() =>
  import('./pages/ExperimentsPage').then((m) => ({ default: m.ExperimentsPage })),
)
const AboutProjectPage = lazy(() =>
  import('./pages/AboutProjectPage').then((m) => ({ default: m.AboutProjectPage })),
)
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })),
)

function RouteLoadingFallback() {
  return (
    <div className="card" role="status" aria-live="polite" style={{ padding: '1.5rem' }}>
      <span style={{ color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
        Loading RAILCORE INDIA simulation view...
      </span>
    </div>
  )
}

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [healthError, setHealthError] = useState<string | null>(null)
  const [meta, setMeta] = useState<MetaResponse | null>(null)
  const [wsState, setWsState] = useState<WsConnectionState>('disconnected')
  const wsClientRef = useRef<SimulationWebSocketClient | null>(null)

  useEffect(() => {
    apiClient
      .getHealth()
      .then(setHealth)
      .catch((err: unknown) =>
        setHealthError(err instanceof Error ? err.message : 'Backend offline'),
      )

    apiClient
      .getMeta()
      .then(setMeta)
      .catch(() => {
        // Fallback handled gracefully by Sidebar route config defaults
      })

    const wsClient = new SimulationWebSocketClient('/ws/simulation')
    wsClientRef.current = wsClient
    wsClient.connect({
      onStateChange: setWsState,
    })

    return () => {
      wsClient.disconnect()
    }
  }, [])

  const handlePingWs = () => {
    wsClientRef.current?.ping()
  }

  return (
    <AppShell
      modules={meta?.modules ?? []}
      health={health}
      healthError={healthError}
      wsState={wsState}
      onPingWs={handlePingWs}
    >
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route path="/" element={<CommandOverviewPage />} />
          <Route path="/network" element={<IndiaNetworkPage />} />
          <Route path="/cache" element={<CacheMemoryLabPage />} />
          <Route path="/virtual-memory" element={<VirtualMemoryLabPage />} />
          <Route path="/arithmetic" element={<IEEE754FareLabPage />} />
          <Route path="/io" element={<IOInterfacingLabPage />} />
          <Route path="/parallel" element={<ParallelProcessingLabPage />} />
          <Route path="/analytics" element={<PerformanceAnalyticsPage />} />
          <Route path="/workload" element={<WorkloadGeneratorPage />} />
          <Route path="/experiments" element={<ExperimentsPage />} />
          <Route path="/about" element={<AboutProjectPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </AppShell>
  )
}

export default App
