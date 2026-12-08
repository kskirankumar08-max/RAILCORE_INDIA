import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Play, RefreshCw } from 'lucide-react'
import { apiClient } from '../api/client'
import { COABarChart } from '../components/charts/COABarChart'
import { MetricCard } from '../components/common/MetricCard'
import { SectionCard } from '../components/common/SectionCard'
import { StatusBadge } from '../components/common/StatusBadge'
import { CinematicTrainHero } from '../components/railway/CinematicTrainHero'
import { HubNetworkPreview } from '../features/network-map/HubNetworkPreview'
import type {
  AnalyticsOverviewResponse,
  HubWorkloadStat,
  IOMode,
  NetworkTopologyResponse,
  UnifiedSimulationResult,
  WorkloadPattern,
} from '../types/api'

export function CommandOverviewPage() {
  const [topology, setTopology] = useState<NetworkTopologyResponse | null>(null)
  const [overview, setOverview] = useState<AnalyticsOverviewResponse | null>(null)
  const [hubStats, setHubStats] = useState<HubWorkloadStat[]>([])
  const [latestUnified, setLatestUnified] = useState<UnifiedSimulationResult | null>(null)
  const [latestFareError, setLatestFareError] = useState<number | null>(null)

  const [loadingOverview, setLoadingOverview] = useState(true)
  const [runningSnapshot, setRunningSnapshot] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [pattern, setPattern] = useState<WorkloadPattern>('peak')
  const [bookings, setBookings] = useState<number>(120)
  const [threads, setThreads] = useState<1 | 2 | 4 | 8>(4)
  const [ioMode, setIoMode] = useState<IOMode>('dma_cycle_stealing')

  const refreshDashboard = useCallback(async () => {
    setLoadingOverview(true)
    setError(null)
    try {
      const [topo, ov, expList] = await Promise.all([
        apiClient.getNetwork(),
        apiClient.getAnalyticsOverview(),
        apiClient.listExperiments({ limit: 5, offset: 0 }),
      ])
      setTopology(topo)
      setOverview(ov)

      // If an experiment exists in SQLite, pull its real hub_metrics & fare precision error
      if (expList.items.length > 0) {
        const latestDetail = await apiClient.getExperiment(expList.items[0].id)
        const hubNameByCode = new Map(topo.hubs.map((h) => [h.code, h.name]))
        if (latestDetail.hub_metrics.length > 0) {
          setHubStats(
            latestDetail.hub_metrics.map((m) => ({
              hub_code: m.hub_code,
              hub_name: hubNameByCode.get(m.hub_code) ?? m.hub_code,
              booking_count: m.booking_count,
              memory_accesses: m.memory_accesses,
              io_bytes: m.io_bytes,
              avg_fare_inr: m.avg_fare_inr,
            })),
          )
        }
        const firstRes = latestDetail.results[0]
        if (firstRes && firstRes.fare_precision_error !== null) {
          setLatestFareError(firstRes.fare_precision_error)
        }
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard telemetry')
    } finally {
      setLoadingOverview(false)
    }
  }, [])

  useEffect(() => {
    void refreshDashboard()
  }, [refreshDashboard])

  const handleRunUnifiedSnapshot = async () => {
    setRunningSnapshot(true)
    setError(null)
    try {
      const defaults = await apiClient.getDefaults()
      const [unified, wl] = await Promise.all([
        apiClient.runUnifiedSimulation({
          experiment_name: `Overview Snapshot (${pattern.toUpperCase()}, ${threads}T)`,
          workload: {
            ...defaults.workload,
            booking_count: bookings,
            pattern,
            thread_count: threads,
          },
          cache: defaults.cache,
          vm: defaults.vm,
          io_mode: ioMode,
          parallel: {
            base_cpi: defaults.parallel.base_cpi,
            coherence_penalty_cycles: defaults.parallel.coherence_penalty_cycles,
            critical_section_fraction: defaults.parallel.critical_section_fraction,
            sync_barrier_cycles_per_thread: 120,
            cpu_clock_mhz: 3000,
            thread_count: threads,
          },
          persist: true,
        }),
        apiClient.generateWorkload({
          ...defaults.workload,
          booking_count: bookings,
          pattern,
          thread_count: threads,
          persist: false,
        }),
      ])
      setLatestUnified(unified)
      setLatestFareError(unified.fare_precision_error)
      setHubStats(wl.summary.hub_stats)
      const updatedOverview = await apiClient.getAnalyticsOverview()
      setOverview(updatedOverview)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unified simulation failed')
    } finally {
      setRunningSnapshot(false)
    }
  }

  const l1Val = latestUnified?.l1_hit_ratio ?? overview?.avg_l1_hit_ratio ?? null
  const l2Val = latestUnified?.l2_hit_ratio ?? overview?.avg_l2_hit_ratio ?? null
  const amatVal = latestUnified?.amat_cycles ?? overview?.avg_amat_cycles ?? null
  const tlbVal = latestUnified?.tlb_hit_ratio ?? overview?.avg_tlb_hit_ratio ?? null
  const cpiVal = latestUnified?.cpi_breakdown.effective_cpi ?? overview?.avg_effective_cpi ?? null
  const ioVal = latestUnified?.io_cpu_availability_pct ?? overview?.avg_io_cpu_utilization ?? null
  const speedupVal = latestUnified?.parallel_speedup ?? overview?.avg_parallel_speedup ?? null
  const fareErrVal = latestUnified?.fare_precision_error ?? latestFareError

  const recentChartData =
    overview?.recent_experiments
      .filter((e) => e.l1_hit_ratio !== null || e.tlb_hit_ratio !== null)
      .slice(0, 6)
      .reverse()
      .map((e) => ({
        name: e.name.length > 14 ? `${e.name.slice(0, 14)}…` : e.name,
        l1Pct: e.l1_hit_ratio !== null ? Number((e.l1_hit_ratio * 100).toFixed(2)) : 0,
        tlbPct: e.tlb_hit_ratio !== null ? Number((e.tlb_hit_ratio * 100).toFixed(2)) : 0,
      })) ?? []

  const cycleChartData = latestUnified
    ? [
        { stage: 'Compute', cycles: latestUnified.cycle_breakdown.base_compute_cycles },
        { stage: 'Cache Stall', cycles: latestUnified.cycle_breakdown.cache_stall_cycles },
        { stage: 'VM Stall', cycles: latestUnified.cycle_breakdown.vm_stall_cycles },
        { stage: 'I/O CPU', cycles: latestUnified.cycle_breakdown.io_cpu_cycles },
        { stage: 'Coherence', cycles: latestUnified.cycle_breakdown.coherence_stall_cycles },
      ]
    : []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Cinematic Animated Indian Passenger Train Hero */}
      <CinematicTrainHero
        totalExperiments={overview ? overview.total_experiments : null}
        avgL1HitRatio={l1Val}
        avgSpeedup={speedupVal}
      />

      {error && <div className="error-banner">{error}</div>}

      {/* 8 COA Command KPI Cards — Backed Strictly by Python Simulation / SQLite Outputs */}
      <div className="grid-metrics">
        <MetricCard
          label="L1 Cache Hit Ratio"
          value={l1Val !== null ? `${(l1Val * 100).toFixed(2)}%` : '—'}
          subtitle={latestUnified ? 'Latest unified snapshot' : 'Average across persisted runs'}
          accent="var(--accent-blue)"
        />
        <MetricCard
          label="L2 Shared Hit Ratio"
          value={l2Val !== null ? `${(l2Val * 100).toFixed(2)}%` : '—'}
          subtitle="Shared L2 cache subsystem"
          accent="var(--accent-teal)"
        />
        <MetricCard
          label="AMAT (Memory Cycles)"
          value={amatVal !== null ? `${amatVal.toFixed(2)} cyc` : '—'}
          subtitle="L1 + L1_MR × (L2 + L2_MR × RAM)"
          accent="var(--accent-purple)"
        />
        <MetricCard
          label="TLB Hit Ratio"
          value={tlbVal !== null ? `${(tlbVal * 100).toFixed(2)}%` : '—'}
          subtitle={
            overview
              ? `Total page faults logged: ${overview.total_page_faults}`
              : 'Virtual memory translation'
          }
          accent="var(--accent-green)"
        />
        <MetricCard
          label="Effective CPI"
          value={cpiVal !== null ? cpiVal.toFixed(3) : '—'}
          subtitle={
            latestUnified
              ? `${latestUnified.total_cpu_cycles.toLocaleString()} total cycles`
              : 'Reconciled compute + stalls'
          }
          accent="var(--navy-secondary)"
        />
        <MetricCard
          label="IEEE 754 Batch Drift"
          value={fareErrVal !== null ? `₹${fareErrVal.toExponential(2)}` : '—'}
          subtitle="float32 vs exact Decimal"
          accent="var(--accent-amber)"
        />
        <MetricCard
          label="I/O CPU Availability"
          value={ioVal !== null ? `${ioVal.toFixed(1)}%` : '—'}
          subtitle={
            latestUnified
              ? `Mode: ${latestUnified.io_selected_mode}`
              : 'PIO / ISR / DMA efficiency'
          }
          accent="var(--accent-coral)"
        />
        <MetricCard
          label="Modelled Speedup"
          value={speedupVal !== null ? `${speedupVal.toFixed(2)}×` : '—'}
          subtitle={
            overview
              ? `${overview.completed_results} result rows / ${overview.total_experiments} saved runs`
              : 'Cache-aware Amdahl scaling'
          }
          accent="var(--accent-blue)"
        />
      </div>

      {/* Main Split: 20-Hub India Network + Quick 6-Module Simulator Runner */}
      <div className="grid-two-col">
        <HubNetworkPreview topology={topology} hubStats={hubStats} />

        <SectionCard
          title="Quick 6-Module Simulation Snapshot"
          subtitle="Executes genuine Python Cache, VM, IEEE 754, I/O, and Parallel simulators and saves to SQLite"
          action={
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '0.32rem 0.65rem', fontSize: '0.76rem' }}
              onClick={() => void refreshDashboard()}
              disabled={loadingOverview}
            >
              <RefreshCw size={13} /> Refresh
            </button>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="ov-pattern">Workload Mode</label>
                <select
                  id="ov-pattern"
                  value={pattern}
                  onChange={(e) => setPattern(e.target.value as WorkloadPattern)}
                >
                  <option value="peak">Peak (Zipf 2,000-Train)</option>
                  <option value="normal">Normal Ticketing Load</option>
                  <option value="tatkal_burst">Tatkal Burst</option>
                  <option value="mixed">Mixed Load</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="ov-bookings">Booking Count</label>
                <input
                  id="ov-bookings"
                  type="number"
                  min={10}
                  max={5000}
                  value={bookings}
                  onChange={(e) => setBookings(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label htmlFor="ov-threads">Booking Cores</label>
                <select
                  id="ov-threads"
                  value={threads}
                  onChange={(e) => setThreads(Number(e.target.value) as 1 | 2 | 4 | 8)}
                >
                  <option value={1}>1 Core</option>
                  <option value={2}>2 Cores</option>
                  <option value={4}>4 Cores</option>
                  <option value={8}>8 Cores</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="ov-io">I/O Mode</label>
                <select
                  id="ov-io"
                  value={ioMode}
                  onChange={(e) => setIoMode(e.target.value as IOMode)}
                >
                  <option value="dma_cycle_stealing">DMA Cycle Stealing</option>
                  <option value="dma_burst">DMA Burst Mode</option>
                  <option value="interrupt_driven">Interrupt-Driven I/O</option>
                  <option value="programmed_io">Programmed I/O</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={runningSnapshot}
                onClick={() => void handleRunUnifiedSnapshot()}
              >
                <Play size={14} />
                {runningSnapshot ? 'Running All 6 Simulators...' : 'Run 6-Module Simulation Snapshot'}
              </button>
              {latestUnified?.experiment_id && (
                <StatusBadge tone="ok">
                  Saved Run: {latestUnified.experiment_id.slice(0, 8)}
                </StatusBadge>
              )}
            </div>

            {cycleChartData.length > 0 ? (
              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy-primary)', marginBottom: '0.35rem' }}>
                  Active Snapshot Cycle Breakdown ({latestUnified?.total_cpu_cycles.toLocaleString()} total cycles)
                </div>
                <COABarChart
                  data={cycleChartData}
                  xKey="stage"
                  series={[{ dataKey: 'cycles', name: 'CPU Cycles', color: '#3978F6' }]}
                  height={215}
                />
              </div>
            ) : recentChartData.length > 0 ? (
              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy-primary)', marginBottom: '0.35rem' }}>
                  Recent SQLite Experiments: L1 vs TLB Hit Ratio (%)
                </div>
                <COABarChart
                  data={recentChartData}
                  xKey="name"
                  series={[
                    { dataKey: 'l1Pct', name: 'L1 Hit %', color: '#3978F6' },
                    { dataKey: 'tlbPct', name: 'TLB Hit %', color: '#12B8A6' },
                  ]}
                  height={215}
                />
              </div>
            ) : (
              <div className="empty-state">
                No SQLite simulation metrics recorded yet. Click &ldquo;Run 6-Module Simulation Snapshot&rdquo; above
                or open any COA lab to execute genuine Python hardware simulations.
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', paddingTop: '0.25rem' }}>
              {[
                { to: '/cache', label: 'Cache Lab' },
                { to: '/virtual-memory', label: 'VM & TLB Lab' },
                { to: '/arithmetic', label: 'IEEE 754 Lab' },
                { to: '/io', label: 'I/O & DMA Lab' },
                { to: '/parallel', label: 'Parallel Cores' },
                { to: '/workload', label: 'Workload Generator' },
              ].map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="btn btn-secondary"
                  style={{ padding: '0.3rem 0.65rem', fontSize: '0.75rem' }}
                >
                  {item.label} <ArrowRight size={12} />
                </Link>
              ))}
            </div>
          </div>
        </SectionCard>
      </div>
    </div>
  )
}
