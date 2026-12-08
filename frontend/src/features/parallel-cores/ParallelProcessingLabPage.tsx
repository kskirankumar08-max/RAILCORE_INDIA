import { useState, type FormEvent } from 'react'
import { Cpu, Layers } from 'lucide-react'
import { apiClient } from '../../api/client'
import { COABarChart } from '../../components/charts/COABarChart'
import { COALineChart } from '../../components/charts/COALineChart'
import { MetricCard } from '../../components/common/MetricCard'
import { SectionCard } from '../../components/common/SectionCard'
import { StatusBadge } from '../../components/common/StatusBadge'
import type {
  CacheConfig,
  ParallelConfig,
  ParallelResult,
  WorkloadConfig,
  WorkloadPattern,
} from '../../types/api'

const DEFAULT_WORKLOAD: WorkloadConfig = {
  seed: 42,
  booking_count: 200,
  pattern: 'peak',
  base_virtual_address: 0x10000000,
  working_set_pages: 64,
  page_size_bytes: 4096,
  thread_count: 4,
  preview_limit: 40,
  train_count: 2000,
  hot_train_fraction: 0.1,
  hot_request_share: 0.719,
}

const DEFAULT_CACHE: CacheConfig = {
  l1: {
    size_kb: 16,
    block_size_bytes: 32,
    associativity: 4,
    mapping_policy: 'set_associative',
    replacement_policy: 'lru',
    write_policy: 'write_back',
    hit_latency_cycles: 1,
  },
  l2: {
    size_kb: 256,
    block_size_bytes: 64,
    associativity: 8,
    mapping_policy: 'set_associative',
    replacement_policy: 'lru',
    write_policy: 'write_back',
    hit_latency_cycles: 12,
  },
  ram_latency_cycles: 96,
  base_cpi: 1.0,
  mem_accesses_per_instruction: 0.35,
  private_l1_per_thread: true,
  random_seed: 42,
}

const DEFAULT_PARALLEL: ParallelConfig = {
  thread_count: 4,
  base_cpi: 1.0,
  coherence_penalty_cycles: 18,
  critical_section_fraction: 0.1,
  sync_barrier_cycles_per_thread: 120,
  cpu_clock_mhz: 3000.0,
}

export function ParallelProcessingLabPage() {
  const [workload, setWorkload] = useState<WorkloadConfig>(DEFAULT_WORKLOAD)
  const [parallel, setParallel] = useState<ParallelConfig>(DEFAULT_PARALLEL)
  const [persist, setPersist] = useState(false)
  const [result, setResult] = useState<ParallelResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleRun = async (e?: FormEvent) => {
    e?.preventDefault()
    setLoading(true)
    setError(null)
    try {
      const res = await apiClient.simulateParallel({
        workload: { ...workload, thread_count: parallel.thread_count },
        cache: DEFAULT_CACHE,
        parallel,
        persist,
      })
      setResult(res)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Parallel simulation failed')
    } finally {
      setLoading(false)
    }
  }

  const activePoint =
    result?.scaling_curve.find((pt) => pt.threads === result.active_threads) ?? null

  const speedupChartData =
    result?.scaling_curve.map((pt) => ({
      cores: `${pt.threads} Core${pt.threads > 1 ? 's' : ''}`,
      modelledSpeedup: pt.modelled_speedup,
      amdahlSpeedup: pt.theoretical_amdahl_speedup,
    })) ?? []

  const throughputChartData =
    result?.scaling_curve.map((pt) => ({
      cores: `${pt.threads}T`,
      throughput: pt.throughput_bookings_per_sec,
      efficiencyPct: pt.modelled_efficiency_pct,
    })) ?? []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
      <div className="grid-metrics">
        <MetricCard
          label={`Modelled Multi-Core Speedup (${parallel.thread_count}T)`}
          value={activePoint ? `${activePoint.modelled_speedup.toFixed(2)}×` : '—'}
          subtitle={
            activePoint
              ? `Theoretical Amdahl: ${activePoint.theoretical_amdahl_speedup.toFixed(2)}×`
              : 'Run parallel scaling'
          }
          accent="var(--accent-cyan)"
        />
        <MetricCard
          label="Modelled Parallel Efficiency"
          value={activePoint ? `${activePoint.modelled_efficiency_pct.toFixed(1)}%` : '—'}
          subtitle={
            activePoint
              ? `Amdahl Ideal: ${activePoint.theoretical_efficiency_pct.toFixed(1)}%`
              : 'Speedup / N'
          }
          accent="var(--accent-emerald)"
        />
        <MetricCard
          label="Simulated Throughput (Bookings/s)"
          value={activePoint ? activePoint.throughput_bookings_per_sec.toLocaleString() : '—'}
          subtitle={
            activePoint
              ? `${activePoint.total_cycles.toLocaleString()} cycles • Achieved CPU throughput`
              : 'Achieved CPU rate (distinct from offered arrival rate)'
          }
          accent="var(--accent-indigo)"
        />
        <MetricCard
          label="Shared L2 & Coherence"
          value={
            result
              ? `${(result.shared_l2_hit_ratio * 100).toFixed(1)}% L2`
              : '—'
          }
          subtitle={
            activePoint
              ? `${activePoint.l1_coherence_invalidations.toLocaleString()} L1 invalidations`
              : 'Private L1 -> Shared L2'
          }
          accent="var(--accent-amber)"
        />
      </div>

      <div className="grid-two-col">
        <SectionCard
          title="Multi-Core Booking Server Configuration"
          subtitle="Independent private L1 caches per core sharing one unified L2 cache & RAM"
          action={<StatusBadge tone="info">Module 5 • Parallel</StatusBadge>}
        >
          <form onSubmit={handleRun} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: '0.4rem' }}>
                Active Core Count
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {([1, 2, 4, 8] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={parallel.thread_count === n ? 'btn btn-primary' : 'btn btn-secondary'}
                    style={{ padding: '0.38rem 0.85rem' }}
                    onClick={() => setParallel({ ...parallel, thread_count: n })}
                  >
                    {n} {n === 1 ? 'Core' : 'Cores'}
                  </button>
                ))}
              </div>
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="par-pattern">Workload Mode</label>
                <select
                  id="par-pattern"
                  value={workload.pattern}
                  onChange={(e) => setWorkload({ ...workload, pattern: e.target.value as WorkloadPattern })}
                >
                  <option value="peak">Peak (Zipf 71.9% Hot)</option>
                  <option value="normal">Normal Ticketing Load</option>
                  <option value="tatkal_burst">Tatkal Burst</option>
                  <option value="mixed">Mixed</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="par-bookings">Bookings</label>
                <input
                  id="par-bookings"
                  type="number"
                  min={1}
                  max={10000}
                  value={workload.booking_count}
                  onChange={(e) => setWorkload({ ...workload, booking_count: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="par-seed">Seed</label>
                <input
                  id="par-seed"
                  type="number"
                  min={0}
                  value={workload.seed}
                  onChange={(e) => setWorkload({ ...workload, seed: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="par-serial">Serial Fraction (1 - P)</label>
                <input
                  id="par-serial"
                  type="number"
                  step="0.01"
                  min={0}
                  max={0.9}
                  value={parallel.critical_section_fraction}
                  onChange={(e) =>
                    setParallel({ ...parallel, critical_section_fraction: Number(e.target.value) })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="par-coh">Coherence Penalty (Cycles)</label>
                <input
                  id="par-coh"
                  type="number"
                  min={0}
                  max={500}
                  value={parallel.coherence_penalty_cycles}
                  onChange={(e) =>
                    setParallel({ ...parallel, coherence_penalty_cycles: Number(e.target.value) })
                  }
                />
              </div>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              <input type="checkbox" checked={persist} onChange={(e) => setPersist(e.target.checked)} />
              Save parallel experiment to SQLite
            </label>

            {error && <div style={{ color: 'var(--accent-rose)', fontSize: '0.82rem' }}>{error}</div>}

            <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? 'Simulating 1/2/4/8 Cores...' : 'Run 1/2/4/8-Core Simulation'}
              </button>
              {result?.experiment_id && (
                <StatusBadge tone="ok">Saved: {result.experiment_id.slice(0, 8)}</StatusBadge>
              )}
            </div>
          </form>
        </SectionCard>

        <SectionCard
          title="Private L1 + Shared L2 Coherence Architecture"
          subtitle={`Active Topology: ${parallel.thread_count} Core(s) • Amdahl P = ${((1 - parallel.critical_section_fraction) * 100).toFixed(0)}%`}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${Math.min(4, parallel.thread_count)}, minmax(0, 1fr))`,
                gap: '0.5rem',
              }}
            >
              {(result?.core_stats ?? Array.from({ length: parallel.thread_count }, (_, i) => ({
                core_id: i,
                l1_hit_ratio: 0,
                coherence_invalidations: 0,
                memory_accesses: 0,
              }))).map((core) => (
                <div
                  key={core.core_id}
                  style={{
                    padding: '0.6rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--accent-indigo)',
                    background: 'rgba(129, 140, 248, 0.1)',
                    fontSize: '0.74rem',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontWeight: 700 }}>
                    <Cpu size={13} /> Core {core.core_id}
                  </div>
                  <div className="mono" style={{ color: 'var(--accent-emerald)' }}>
                    L1: {result ? `${(core.l1_hit_ratio * 100).toFixed(1)}%` : 'Private 16KB'}
                  </div>
                  <div className="mono" style={{ color: 'var(--text-secondary)', fontSize: '0.69rem' }}>
                    Inval: {core.coherence_invalidations}
                  </div>
                </div>
              ))}
            </div>

            <div
              style={{
                padding: '0.8rem',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--accent-cyan)',
                background: 'rgba(34, 211, 238, 0.1)',
                textAlign: 'center',
              }}
            >
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.85rem' }}>
                <Layers size={16} color="#12B8A6" /> Shared L2 Cache (256 KB) → Main RAM
              </div>
              <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                {result
                  ? `${result.shared_l2_hits.toLocaleString()} hits / ${result.shared_l2_misses.toLocaleString()} misses (${(result.shared_l2_hit_ratio * 100).toFixed(2)}%)`
                  : 'All cores contend on shared L2 ports and invalidate peer L1 lines on write'}
              </div>
            </div>

            <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              Amdahl&apos;s Law: Speedup(N) = 1 / ((1 - P) + P / N) — explicitly separated from cache-aware modelled multi-core speedup.
            </div>
          </div>
        </SectionCard>
      </div>

      {result && (
        <>
          <div className="grid-two-col">
            <SectionCard
              title="Theoretical Amdahl vs Modelled Multi-Core Speedup"
              subtitle="Contention, L1 coherence invalidations, and sync barriers create the gap below ideal Amdahl"
            >
              <COALineChart
                data={speedupChartData}
                xKey="cores"
                series={[
                  { dataKey: 'amdahlSpeedup', name: 'Theoretical Amdahl', color: '#303C80', dashed: true },
                  { dataKey: 'modelledSpeedup', name: 'Cache-Aware Modelled', color: '#3978F6' },
                ]}
              />
            </SectionCard>

            <SectionCard
              title="Throughput & Parallel Efficiency Across 1–8 Cores"
              subtitle="Bookings/sec vs Parallel Efficiency (%)"
            >
              <COABarChart
                data={throughputChartData}
                xKey="cores"
                series={[
                  { dataKey: 'throughput', name: 'Bookings / sec', color: '#25B887' },
                  { dataKey: 'efficiencyPct', name: 'Efficiency %', color: '#F5A623' },
                ]}
              />
            </SectionCard>
          </div>

          <SectionCard
            title={`Per-Core Private L1 Metrics (${result.active_threads} Active Cores)`}
            subtitle={`Workload Digest: ${result.workload_digest} • ${result.total_memory_accesses.toLocaleString()} memory accesses`}
          >
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Core</th>
                    <th>Memory Ops</th>
                    <th>Instructions</th>
                    <th>L1 Hits</th>
                    <th>L1 Misses</th>
                    <th>L1 Hit %</th>
                    <th>L1 Evictions</th>
                    <th>Coherence Inval.</th>
                    <th>Core Cycles</th>
                  </tr>
                </thead>
                <tbody>
                  {result.core_stats.map((c) => (
                    <tr key={c.core_id}>
                      <td className="mono">Core {c.core_id}</td>
                      <td className="mono">{c.memory_accesses.toLocaleString()}</td>
                      <td className="mono">{c.instructions_executed.toLocaleString()}</td>
                      <td className="mono">{c.l1_hits.toLocaleString()}</td>
                      <td className="mono">{c.l1_misses.toLocaleString()}</td>
                      <td className="mono">{(c.l1_hit_ratio * 100).toFixed(2)}%</td>
                      <td className="mono">{c.l1_evictions}</td>
                      <td className="mono">{c.coherence_invalidations}</td>
                      <td className="mono">{c.core_execution_cycles.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </>
      )}
    </div>
  )
}
