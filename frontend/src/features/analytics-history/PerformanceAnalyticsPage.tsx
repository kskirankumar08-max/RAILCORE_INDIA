import { useCallback, useEffect, useState } from 'react'
import { Download, Printer } from 'lucide-react'
import { apiClient } from '../../api/client'
import { COABarChart } from '../../components/charts/COABarChart'
import { COALineChart } from '../../components/charts/COALineChart'
import { MetricCard } from '../../components/common/MetricCard'
import { SectionCard } from '../../components/common/SectionCard'
import { StatusBadge } from '../../components/common/StatusBadge'
import type {
  AnalyticsEightChartsResponse,
  AnalyticsOverviewResponse,
  ExperimentDetailResponse,
  SimulationJobStatus,
  WorkloadPattern,
} from '../../types/api'

export function PerformanceAnalyticsPage() {
  const [overview, setOverview] = useState<AnalyticsOverviewResponse | null>(null)
  const [sweeps, setSweeps] = useState<AnalyticsEightChartsResponse | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [compared, setCompared] = useState<ExperimentDetailResponse[]>([])
  const [printReport, setPrintReport] = useState<ExperimentDetailResponse | null>(null)

  const [job, setJob] = useState<SimulationJobStatus | null>(null)
  const [pattern, setPattern] = useState<WorkloadPattern>('peak')
  const [bookings, setBookings] = useState<number>(120)
  const [threads, setThreads] = useState<1 | 2 | 4 | 8>(4)
  const [loadingSweeps, setLoadingSweeps] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refreshOverview = useCallback(async () => {
    try {
      const ov = await apiClient.getAnalyticsOverview()
      setOverview(ov)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load analytics overview')
    }
  }, [])

  useEffect(() => {
    void refreshOverview()
  }, [refreshOverview])

  useEffect(() => {
    if (!job || (job.status !== 'queued' && job.status !== 'running')) return
    const timer = window.setInterval(() => {
      apiClient
        .getSimulationJob(job.job_id)
        .then((next) => {
          setJob(next)
          if (next.status === 'completed') {
            void refreshOverview()
          }
        })
        .catch(() => {
          // Ignore transient poll error
        })
    }, 300)
    return () => window.clearInterval(timer)
  }, [job, refreshOverview])

  const handleLaunchBackgroundRun = async () => {
    setError(null)
    try {
      const defaults = await apiClient.getDefaults()
      const launched = await apiClient.submitSimulationJob({
        experiment_name: `Unified ${pattern.toUpperCase()} (${threads}T)`,
        workload: {
          ...defaults.workload,
          booking_count: bookings,
          pattern,
          thread_count: threads,
        },
        cache: defaults.cache,
        vm: defaults.vm,
        io_mode: 'dma_cycle_stealing',
        parallel: { ...defaults.parallel, thread_count: threads, sync_barrier_cycles_per_thread: 120, cpu_clock_mhz: 3000 },
        persist: true,
      })
      setJob(launched)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to submit simulation job')
    }
  }

  const handleRunSweeps = async () => {
    setLoadingSweeps(true)
    setError(null)
    try {
      const res = await apiClient.runAnalyticsSweeps({
        seed: 42,
        booking_count: bookings,
        pattern,
        base_virtual_address: 0x10000000,
        working_set_pages: 64,
        page_size_bytes: 4096,
        thread_count: threads,
        preview_limit: 25,
      })
      setSweeps(res)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to compute 8 COA sweeps')
    } finally {
      setLoadingSweeps(false)
    }
  }

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(0, 6),
    )
  }

  const handleCompareSelected = async () => {
    if (selectedIds.length < 2) return
    setError(null)
    try {
      const res = await apiClient.compareExperiments(selectedIds)
      setCompared(res.items)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Comparison failed')
    }
  }

  const handleOpenPrintable = async (id: string) => {
    try {
      const detail = await apiClient.getExperiment(id)
      setPrintReport(detail)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load printable summary')
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
      <div className="grid-metrics">
        <MetricCard
          label="Persisted Experiments"
          value={overview ? overview.total_experiments : '—'}
          subtitle={overview ? `${overview.completed_results} result snapshots` : 'SQLite history'}
          accent="var(--accent-cyan)"
        />
        <MetricCard
          label="Avg L1 / TLB Hit Ratio"
          value={
            overview?.avg_l1_hit_ratio !== null && overview?.avg_l1_hit_ratio !== undefined
              ? `${(overview.avg_l1_hit_ratio * 100).toFixed(1)}%`
              : '—'
          }
          subtitle={
            overview?.avg_tlb_hit_ratio !== null && overview?.avg_tlb_hit_ratio !== undefined
              ? `Avg TLB: ${(overview.avg_tlb_hit_ratio * 100).toFixed(1)}%`
              : 'No saved runs yet'
          }
          accent="var(--accent-emerald)"
        />
        <MetricCard
          label="Avg AMAT / Eff. CPI"
          value={
            overview?.avg_amat_cycles !== null && overview?.avg_amat_cycles !== undefined
              ? `${overview.avg_amat_cycles.toFixed(2)}c`
              : '—'
          }
          subtitle={
            overview?.avg_effective_cpi !== null && overview?.avg_effective_cpi !== undefined
              ? `Eff. CPI: ${overview.avg_effective_cpi.toFixed(2)}`
              : 'Computed from SQLite'
          }
          accent="var(--accent-amber)"
        />
        <MetricCard
          label="Avg Parallel Speedup"
          value={
            overview?.avg_parallel_speedup !== null && overview?.avg_parallel_speedup !== undefined
              ? `${overview.avg_parallel_speedup.toFixed(2)}×`
              : '—'
          }
          subtitle={
            overview ? `Total page faults logged: ${overview.total_page_faults}` : 'Run unified server'
          }
          accent="var(--accent-indigo)"
        />
      </div>

      <SectionCard
        title="Unified 6-Module Simulation Runner & 8-Chart Sweep Engine"
        subtitle="Runs genuine Python simulators in background threads and persists results to SQLite"
        action={<StatusBadge tone="info">Module 6 • Analytics</StatusBadge>}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="an-pattern">Workload Mode</label>
              <select
                id="an-pattern"
                value={pattern}
                onChange={(e) => setPattern(e.target.value as WorkloadPattern)}
              >
                <option value="peak">Peak (Zipf 2000-Train)</option>
                <option value="normal">Normal Ticketing Load</option>
                <option value="tatkal_burst">Tatkal Burst</option>
                <option value="mixed">Mixed</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="an-bookings">Booking Count</label>
              <input
                id="an-bookings"
                type="number"
                min={10}
                max={10000}
                value={bookings}
                onChange={(e) => setBookings(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="an-threads">Active Threads</label>
              <select
                id="an-threads"
                value={threads}
                onChange={(e) => setThreads(Number(e.target.value) as 1 | 2 | 4 | 8)}
              >
                <option value={1}>1 Core</option>
                <option value={2}>2 Cores</option>
                <option value={4}>4 Cores</option>
                <option value={8}>8 Cores</option>
              </select>
            </div>
          </div>

          {error && <div style={{ color: 'var(--accent-rose)', fontSize: '0.82rem' }}>{error}</div>}

          <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={job?.status === 'running' || job?.status === 'queued' || job?.status === 'committing'}
              onClick={() => void handleLaunchBackgroundRun()}
            >
              Run Full 6-Module Simulation (Background)
            </button>
            {job && (job.status === 'running' || job.status === 'queued') && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void apiClient.cancelSimulationJob(job.job_id).then(setJob)}
              >
                Cancel Job
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              disabled={loadingSweeps}
              onClick={() => void handleRunSweeps()}
            >
              {loadingSweeps ? 'Computing 8 Sweeps...' : 'Generate All 8 Comparative Charts'}
            </button>
            <a
              href={apiClient.getExportCsvUrl()}
              className="btn btn-secondary"
              style={{ textDecoration: 'none' }}
            >
              <Download size={14} /> Export All CSV
            </a>
          </div>

          {job && (
            <div
              style={{
                padding: '0.7rem 0.9rem',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-surface-alt)',
                border: '1px solid var(--border-subtle)',
                fontSize: '0.8rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span>
                  Job <span className="mono">{job.job_id.slice(0, 8)}</span>: {job.stage}
                </span>
                <span className="mono">{job.progress_pct}% ({job.status})</span>
              </div>
              {job.result && (
                <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--accent-emerald)' }}>
                  L1: {(job.result.l1_hit_ratio * 100).toFixed(2)}% • TLB: {(job.result.tlb_hit_ratio * 100).toFixed(2)}% • AMAT: {job.result.amat_cycles.toFixed(2)}c • Eff CPI: {job.result.cpi_breakdown.effective_cpi.toFixed(2)} • Speedup: {job.result.parallel_speedup.toFixed(2)}×
                </div>
              )}
            </div>
          )}
        </div>
      </SectionCard>

      {sweeps && (
        <div className="grid-two-col">
          <SectionCard title="1. Associativity Comparison" subtitle="Direct vs 2-Way vs 4-Way vs Fully Associative">
            <COABarChart
              data={sweeps.associativity_chart.map((p) => ({
                name: p.label,
                l1HitPct: p.primary_value,
                amat: p.secondary_value ?? 0,
              }))}
              xKey="name"
              series={[
                { dataKey: 'l1HitPct', name: 'L1 Hit %', color: '#25B887' },
                { dataKey: 'amat', name: 'AMAT (c)', color: '#F5A623' },
              ]}
            />
          </SectionCard>

          <SectionCard title="2. Replacement Policy (FIFO vs LRU vs Random)" subtitle="L1 Hit % & AMAT">
            <COABarChart
              data={sweeps.replacement_policy_chart.map((p) => ({
                name: p.label,
                l1HitPct: p.primary_value,
                amat: p.secondary_value ?? 0,
              }))}
              xKey="name"
              series={[
                { dataKey: 'l1HitPct', name: 'L1 Hit %', color: '#3978F6' },
                { dataKey: 'amat', name: 'AMAT (c)', color: '#FF765E' },
              ]}
            />
          </SectionCard>

          <SectionCard title="3. Cache Block Size Sweep" subtitle="16 B vs 32 B vs 64 B vs 128 B">
            <COABarChart
              data={sweeps.block_size_chart.map((p) => ({
                name: p.label,
                l1HitPct: p.primary_value,
                amat: p.secondary_value ?? 0,
              }))}
              xKey="name"
              series={[
                { dataKey: 'l1HitPct', name: 'L1 Hit %', color: '#8B6CEF' },
                { dataKey: 'amat', name: 'AMAT (c)', color: '#F5A623' },
              ]}
            />
          </SectionCard>

          <SectionCard title="4. Cache Capacity Sweep" subtitle="4 KB to 64 KB L1 Capacity">
            <COALineChart
              data={sweeps.capacity_chart.map((p) => ({
                name: p.label,
                l1HitPct: p.primary_value,
                amat: p.secondary_value ?? 0,
              }))}
              xKey="name"
              series={[
                { dataKey: 'l1HitPct', name: 'L1 Hit %', color: '#25B887' },
                { dataKey: 'amat', name: 'AMAT (c)', color: '#FF765E' },
              ]}
            />
          </SectionCard>

          <SectionCard title="5. TLB Size Sweep" subtitle="4 to 64 TLB Entries">
            <COALineChart
              data={sweeps.tlb_size_chart.map((p) => ({
                name: p.label,
                tlbHitPct: p.primary_value,
                avgCycles: p.secondary_value ?? 0,
              }))}
              xKey="name"
              series={[{ dataKey: 'tlbHitPct', name: 'TLB Hit %', color: '#12B8A6' }]}
            />
          </SectionCard>

          <SectionCard title="6. Physical Frames Sweep" subtitle="Page Faults across 8 to 128 Frames">
            <COABarChart
              data={sweeps.physical_frames_chart.map((p) => ({
                name: p.label,
                pageFaults: p.primary_value,
              }))}
              xKey="name"
              series={[{ dataKey: 'pageFaults', name: 'Page Faults', color: '#FF765E' }]}
            />
          </SectionCard>

          <SectionCard title="7. I/O Interfacing Comparison" subtitle="PIO vs Interrupt vs DMA Modes">
            <COABarChart
              data={sweeps.io_modes_chart.map((p) => ({
                name: p.label,
                cpuAvailPct: p.primary_value,
              }))}
              xKey="name"
              series={[{ dataKey: 'cpuAvailPct', name: 'CPU Availability %', color: '#25B887' }]}
            />
          </SectionCard>

          <SectionCard title="8. Parallel Thread Scaling (1–8 Cores)" subtitle="Modelled Multi-Core vs Amdahl Theoretical Speedup">
            <COALineChart
              data={sweeps.parallel_threads_chart.map((p) => ({
                name: p.label,
                modelled: p.primary_value,
                amdahl: p.secondary_value ?? 0,
              }))}
              xKey="name"
              series={[
                { dataKey: 'amdahl', name: 'Amdahl Ideal', color: '#303C80', dashed: true },
                { dataKey: 'modelled', name: 'Cache-Aware Modelled', color: '#3978F6' },
              ]}
            />
          </SectionCard>
        </div>
      )}

      <SectionCard
        title="Compare Persisted SQLite Experiments"
        subtitle="Select 2 or more runs to compare side-by-side or open a printable report"
        action={
          <button
            type="button"
            className="btn btn-primary"
            disabled={selectedIds.length < 2}
            onClick={() => void handleCompareSelected()}
          >
            Compare Selected ({selectedIds.length})
          </button>
        }
      >
        {!overview || overview.recent_experiments.length === 0 ? (
          <div style={{ color: 'var(--text-secondary)', padding: '1rem 0' }}>
            No persisted experiments yet. Run &ldquo;Full 6-Module Simulation&rdquo; above to populate SQLite analytics.
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Pick</th>
                  <th>Name</th>
                  <th>Module</th>
                  <th>L1 Hit %</th>
                  <th>AMAT</th>
                  <th>Eff. CPI</th>
                  <th>Speedup</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {overview.recent_experiments.map((exp) => (
                  <tr key={exp.id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(exp.id)}
                        onChange={() => toggleSelect(exp.id)}
                        aria-label={`Select ${exp.name}`}
                      />
                    </td>
                    <td>{exp.name}</td>
                    <td className="mono">{exp.module}</td>
                    <td className="mono">
                      {exp.l1_hit_ratio !== null ? `${(exp.l1_hit_ratio * 100).toFixed(2)}%` : '—'}
                    </td>
                    <td className="mono">
                      {exp.amat_cycles !== null ? `${exp.amat_cycles.toFixed(2)}c` : '—'}
                    </td>
                    <td className="mono">
                      {exp.effective_cpi !== null ? exp.effective_cpi.toFixed(2) : '—'}
                    </td>
                    <td className="mono">
                      {exp.parallel_speedup !== null ? `${exp.parallel_speedup.toFixed(2)}×` : '—'}
                    </td>
                    <td style={{ display: 'flex', gap: '0.4rem' }}>
                      <a
                        href={apiClient.getExportCsvUrl(exp.id)}
                        className="btn btn-secondary"
                        style={{ padding: '0.28rem 0.55rem', fontSize: '0.74rem', textDecoration: 'none' }}
                      >
                        CSV
                      </a>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ padding: '0.28rem 0.55rem', fontSize: '0.74rem' }}
                        onClick={() => void handleOpenPrintable(exp.id)}
                      >
                        <Printer size={12} /> Report
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {compared.length >= 2 && (
        <SectionCard title="Side-by-Side Experiment Comparison" subtitle="Actual SQLite persisted metrics">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Metric</th>
                  {compared.map((c) => (
                    <th key={c.id}>{c.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[
                  ['Module', (c: ExperimentDetailResponse) => c.module],
                  ['Seed', (c: ExperimentDetailResponse) => String(c.seed)],
                  [
                    'L1 Hit Ratio',
                    (c: ExperimentDetailResponse) =>
                      c.results[0]?.l1_hit_ratio != null
                        ? `${(c.results[0].l1_hit_ratio * 100).toFixed(2)}%`
                        : '—',
                  ],
                  [
                    'TLB Hit Ratio',
                    (c: ExperimentDetailResponse) =>
                      c.results[0]?.tlb_hit_ratio != null
                        ? `${(c.results[0].tlb_hit_ratio * 100).toFixed(2)}%`
                        : '—',
                  ],
                  [
                    'AMAT (Cycles)',
                    (c: ExperimentDetailResponse) =>
                      c.results[0]?.amat_cycles != null ? c.results[0].amat_cycles.toFixed(3) : '—',
                  ],
                  [
                    'Effective CPI',
                    (c: ExperimentDetailResponse) =>
                      c.results[0]?.effective_cpi != null ? c.results[0].effective_cpi.toFixed(3) : '—',
                  ],
                  [
                    'Parallel Speedup',
                    (c: ExperimentDetailResponse) =>
                      c.results[0]?.parallel_speedup != null
                        ? `${c.results[0].parallel_speedup.toFixed(2)}×`
                        : '—',
                  ],
                ].map(([label, getter]) => (
                  <tr key={label as string}>
                    <td><strong>{label as string}</strong></td>
                    {compared.map((c) => (
                      <td key={c.id} className="mono">
                        {(getter as (x: ExperimentDetailResponse) => string)(c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {printReport && (
        <SectionCard
          title={`Printable Experiment Summary: ${printReport.name}`}
          subtitle={`ID: ${printReport.id} • Created: ${new Date(printReport.created_at).toLocaleString()}`}
          action={
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <button type="button" className="btn btn-primary" onClick={() => window.print()}>
                <Printer size={14} /> Print Summary
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setPrintReport(null)}>
                Close
              </button>
            </div>
          }
        >
          <pre
            className="mono"
            style={{
              fontSize: '0.75rem',
              background: 'var(--bg-surface-alt)',
              padding: '0.85rem',
              borderRadius: 'var(--radius-sm)',
              overflowX: 'auto',
            }}
          >
            {JSON.stringify(printReport.results[0]?.metrics ?? printReport.config, null, 2)}
          </pre>
        </SectionCard>
      )}
    </div>
  )
}
