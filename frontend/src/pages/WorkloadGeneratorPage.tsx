import { useEffect, useState, type FormEvent } from 'react'
import { Activity, Play } from 'lucide-react'
import { apiClient } from '../api/client'
import { COABarChart } from '../components/charts/COABarChart'
import { MetricCard } from '../components/common/MetricCard'
import { SectionCard } from '../components/common/SectionCard'
import { StatusBadge } from '../components/common/StatusBadge'
import type {
  HubNode,
  WorkloadConfig,
  WorkloadPattern,
  WorkloadTraceResponse,
} from '../types/api'

const DEFAULT_WORKLOAD: WorkloadConfig = {
  seed: 42,
  booking_count: 400,
  pattern: 'peak',
  hub_filter: null,
  base_virtual_address: 0x10000000,
  working_set_pages: 64,
  page_size_bytes: 4096,
  thread_count: 4,
  preview_limit: 40,
  train_count: 2000,
  hot_train_fraction: 0.1,
  hot_request_share: 0.719,
  target_memory_accesses: null,
  arrival_rate_rps: null,
}

export function WorkloadGeneratorPage() {
  const [config, setConfig] = useState<WorkloadConfig>(DEFAULT_WORKLOAD)
  const [hubs, setHubs] = useState<HubNode[]>([])
  const [selectedHubs, setSelectedHubs] = useState<string[]>([])
  const [useTargetOps, setUseTargetOps] = useState(false)
  const [targetOps, setTargetOps] = useState<number>(50000)
  const [persist, setPersist] = useState(false)
  const [experimentName, setExperimentName] = useState('')

  const [trace, setTrace] = useState<WorkloadTraceResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    apiClient
      .getNetwork()
      .then((res) => setHubs(res.hubs))
      .catch(() => {
        // Non-blocking hub list load
      })
  }, [])

  const toggleHub = (code: string) => {
    setSelectedHubs((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    )
  }

  const handleGenerate = async (e?: FormEvent) => {
    e?.preventDefault()
    setLoading(true)
    setError(null)
    try {
      const res = await apiClient.generateWorkload({
        ...config,
        hub_filter: selectedHubs.length > 0 ? selectedHubs : null,
        target_memory_accesses: useTargetOps ? targetOps : null,
        persist,
        experiment_name: experimentName.trim() ? experimentName.trim() : null,
      })
      setTrace(res)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Workload generation failed')
    } finally {
      setLoading(false)
    }
  }

  const summary = trace?.summary ?? null
  const opChartData = summary?.operation_counts
    ? Object.entries(summary.operation_counts).map(([opName, count]) => ({
        operation: opName.replace(/_/g, ' '),
        count,
      }))
    : []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
      <div className="grid-metrics">
        <MetricCard
          label="Simulated Bookings"
          value={summary ? summary.booking_count.toLocaleString() : '—'}
          subtitle={
            summary
              ? `${summary.pattern} mode • ${summary.train_count} virtual trains`
              : 'Run generator to build deterministic trace'
          }
          accent="var(--accent-blue)"
        />
        <MetricCard
          label="Total Memory Accesses"
          value={summary ? summary.total_memory_accesses.toLocaleString() : '—'}
          subtitle={
            summary
              ? `${summary.read_count.toLocaleString()} R / ${summary.write_count.toLocaleString()} W`
              : 'Full-trace SHA-256 hashed'
          }
          accent="var(--accent-teal)"
        />
        <MetricCard
          label="Hot Train Share"
          value={
            summary?.hot_train_share_actual != null
              ? `${(summary.hot_train_share_actual * 100).toFixed(1)}%`
              : '—'
          }
          subtitle={
            summary
              ? `Top ${summary.hot_train_count ?? 0} trains • ${summary.unique_pages_touched} pages`
              : 'Zipf concentration'
          }
          accent="var(--accent-amber)"
        />
        <MetricCard
          label="Offered Arrival Rate"
          value={
            summary?.offered_arrival_rate_rps != null
              ? `${summary.offered_arrival_rate_rps.toFixed(1)} req/s`
              : 'Unset'
          }
          subtitle={
            summary?.simulated_arrival_window_seconds != null
              ? `Window: ${summary.simulated_arrival_window_seconds.toFixed(4)}s (offered load ≠ throughput)`
              : 'Optional schedule rate (separate from CPU throughput)'
          }
          accent="var(--accent-indigo)"
        />
        <MetricCard
          label="SHA-256 Trace Digest"
          value={summary ? summary.trace_digest : '—'}
          subtitle={
            summary
              ? `${(summary.total_io_bytes / 1024).toFixed(1)} KB I/O payload`
              : 'Reproducible seed guarantee'
          }
          accent="var(--accent-purple)"
        />
      </div>

      {error && <div className="error-banner">{error}</div>}

      <div className="grid-two-col">
        <SectionCard
          title="Deterministic Ticketing Workload Generator"
          subtitle="Normal vs Peak Zipf (2,000 trains, top 10% receiving ~71.9% seat-map demand)"
          action={<StatusBadge tone="info">Full-Trace SHA-256</StatusBadge>}
        >
          <form onSubmit={handleGenerate} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="wl-seed">Random Seed</label>
                <input
                  id="wl-seed"
                  type="number"
                  min={0}
                  max={2147483647}
                  value={config.seed}
                  onChange={(e) => setConfig({ ...config, seed: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="wl-pattern">Workload Mode</label>
                <select
                  id="wl-pattern"
                  value={config.pattern}
                  onChange={(e) => setConfig({ ...config, pattern: e.target.value as WorkloadPattern })}
                >
                  <option value="peak">Peak (Zipf 2,000-Train / 71.9% Hot)</option>
                  <option value="normal">Normal Ticketing Load</option>
                  <option value="tatkal_burst">Tatkal Burst</option>
                  <option value="mixed">Mixed Ticketing Load</option>
                  <option value="sequential_scan">Sequential Coach Scan</option>
                  <option value="random_pnr">Random PNR Lookup</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="wl-bookings">Booking Count</label>
                <input
                  id="wl-bookings"
                  type="number"
                  min={1}
                  max={50000}
                  value={config.booking_count}
                  onChange={(e) => setConfig({ ...config, booking_count: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="wl-trains">Virtual Train Catalog</label>
                <input
                  id="wl-trains"
                  type="number"
                  min={10}
                  max={20000}
                  value={config.train_count ?? 2000}
                  onChange={(e) => setConfig({ ...config, train_count: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="wl-pages">Working Set Pages</label>
                <input
                  id="wl-pages"
                  type="number"
                  min={4}
                  max={4096}
                  value={config.working_set_pages}
                  onChange={(e) => setConfig({ ...config, working_set_pages: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="wl-threads">Threads</label>
                <select
                  id="wl-threads"
                  value={config.thread_count}
                  onChange={(e) => setConfig({ ...config, thread_count: Number(e.target.value) })}
                >
                  <option value={1}>1 Thread</option>
                  <option value={2}>2 Threads</option>
                  <option value={4}>4 Threads</option>
                  <option value={8}>8 Threads</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="wl-arrival-rate">Offered Arrival Rate (req/s, optional)</label>
                <input
                  id="wl-arrival-rate"
                  type="number"
                  min={0.01}
                  max={1000000}
                  step="any"
                  placeholder="Optional (e.g., 250)"
                  value={config.arrival_rate_rps ?? ''}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      arrival_rate_rps: e.target.value === '' ? null : Number(e.target.value),
                    })
                  }
                />
              </div>
            </div>

            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                <input
                  type="checkbox"
                  checked={useTargetOps}
                  onChange={(e) => setUseTargetOps(e.target.checked)}
                />
                Override Exact Memory Accesses (up to 200,000+)
              </label>
              {useTargetOps && (
                <input
                  aria-label="Exact target memory accesses"
                  type="number"
                  min={100}
                  max={500000}
                  step={5000}
                  value={targetOps}
                  onChange={(e) => setTargetOps(Number(e.target.value))}
                  style={{
                    width: 140,
                    padding: '0.35rem 0.55rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-strong)',
                  }}
                />
              )}
            </div>

            {hubs.length > 0 && (
              <div>
                <div style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.4rem' }}>
                  Optional Hub Filter ({selectedHubs.length === 0 ? 'All 20 Hubs Active' : `${selectedHubs.length} selected`})
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                  {hubs.map((h) => {
                    const active = selectedHubs.includes(h.code)
                    return (
                      <button
                        key={h.code}
                        type="button"
                        onClick={() => toggleHub(h.code)}
                        className="mono"
                        style={{
                          padding: '0.18rem 0.48rem',
                          fontSize: '0.71rem',
                          borderRadius: '6px',
                          border: active ? '1px solid #3978F6' : '1px solid var(--border-subtle)',
                          background: active ? 'rgba(57, 120, 246, 0.14)' : 'var(--bg-surface-alt)',
                          color: active ? 'var(--ink-blue)' : 'var(--text-secondary)',
                          fontWeight: active ? 700 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        {h.code}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="form-grid">
              <div className="field">
                <label htmlFor="wl-exp-name">Experiment Name (optional)</label>
                <input
                  id="wl-exp-name"
                  type="text"
                  placeholder="e.g., Peak Zipf 200k Baseline"
                  value={experimentName}
                  onChange={(e) => setExperimentName(e.target.value)}
                />
              </div>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              <input type="checkbox" checked={persist} onChange={(e) => setPersist(e.target.checked)} />
              Save workload snapshot and hub stats to SQLite
            </label>

            <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                <Play size={14} /> {loading ? 'Generating Trace...' : 'Generate Workload Trace'}
              </button>
              {trace?.experiment_id && (
                <StatusBadge tone="ok">Saved: {trace.experiment_id.slice(0, 8)}</StatusBadge>
              )}
            </div>
          </form>
        </SectionCard>

        <SectionCard
          title="Five Ticketing Operations Distribution"
          subtitle="seat_map_query • pnr_enquiry • ticket_booking • fare_table_access • refund_request"
          action={<Activity size={16} color="var(--accent-blue)" />}
        >
          {opChartData.length > 0 ? (
            <COABarChart
              data={opChartData}
              xKey="operation"
              series={[{ dataKey: 'count', name: 'Operations', color: '#3978F6' }]}
              height={320}
            />
          ) : (
            <div className="empty-state">
              Generate a trace on the left to visualize the five ticketing operation counts and Zipf hotspot behavior.
            </div>
          )}
        </SectionCard>
      </div>

      {trace && (
        <div className="grid-equal-two">
          <SectionCard
            title="Synthetic Booking Events Preview"
            subtitle={`Showing ${trace.bookings_preview.length} of ${trace.summary.booking_count.toLocaleString()} bookings`}
          >
            <div className="table-wrap" style={{ maxHeight: 330 }}>
              <table>
                <thead>
                  <tr>
                    <th>PNR ID</th>
                    <th>Hub</th>
                    <th>Train</th>
                    <th>Class</th>
                    <th>Fare (INR)</th>
                    <th>Arrival (s)</th>
                    <th>Mem Ops</th>
                  </tr>
                </thead>
                <tbody>
                  {trace.bookings_preview.slice(0, 15).map((b) => (
                    <tr key={b.booking_id}>
                      <td className="mono">{b.booking_id}</td>
                      <td className="mono">{b.hub_code}</td>
                      <td>{b.train_name}</td>
                      <td className="mono">{b.coach_class}</td>
                      <td className="mono">{b.fare_input_base.toFixed(2)}</td>
                      <td className="mono">
                        {b.arrival_time_seconds != null ? `${b.arrival_time_seconds.toFixed(4)}s` : '—'}
                      </td>
                      <td className="mono">{b.access_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>

          <SectionCard
            title="Memory Access Trace Preview"
            subtitle={`Showing first ${Math.min(15, trace.memory_trace_preview.length)} virtual memory accesses`}
          >
            <div className="table-wrap" style={{ maxHeight: 330 }}>
              <table>
                <thead>
                  <tr>
                    <th>Step</th>
                    <th>Thread</th>
                    <th>Op</th>
                    <th>Virtual Address</th>
                    <th>Region</th>
                  </tr>
                </thead>
                <tbody>
                  {trace.memory_trace_preview.slice(0, 15).map((op) => (
                    <tr key={op.step}>
                      <td className="mono">{op.step}</td>
                      <td className="mono">T{op.thread_id}</td>
                      <td>
                        <StatusBadge tone={op.op === 'READ' ? 'info' : 'pending'}>
                          {op.op}
                        </StatusBadge>
                      </td>
                      <td className="mono">{op.virtual_address_hex}</td>
                      <td>{op.region}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  )
}
