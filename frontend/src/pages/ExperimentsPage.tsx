import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, GitCompare, Printer, RefreshCw, Search, Trash2 } from 'lucide-react'
import { apiClient } from '../api/client'
import { SectionCard } from '../components/common/SectionCard'
import { StatusBadge } from '../components/common/StatusBadge'
import type { ExperimentDetailResponse, ExperimentResponse, ModuleType } from '../types/api'

export function ExperimentsPage() {
  const [items, setItems] = useState<ExperimentResponse[]>([])
  const [total, setTotal] = useState(0)
  const [moduleFilter, setModuleFilter] = useState<ModuleType | 'all'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [compared, setCompared] = useState<ExperimentDetailResponse[]>([])
  const [selected, setSelected] = useState<ExperimentDetailResponse | null>(null)
  const [printReport, setPrintReport] = useState<ExperimentDetailResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadExperiments = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await apiClient.listExperiments({
        limit: 100,
        offset: 0,
        module: moduleFilter === 'all' ? undefined : moduleFilter,
      })
      setItems(res.items)
      setTotal(res.total)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load experiments')
    } finally {
      setLoading(false)
    }
  }, [moduleFilter])

  useEffect(() => {
    void loadExperiments()
  }, [loadExperiments])

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      (exp) =>
        exp.name.toLowerCase().includes(q) ||
        exp.module.toLowerCase().includes(q) ||
        exp.id.toLowerCase().includes(q),
    )
  }, [items, searchQuery])

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const handleInspect = async (id: string) => {
    setError(null)
    try {
      const detail = await apiClient.getExperiment(id)
      setSelected(detail)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to inspect experiment')
    }
  }

  const handleOpenPrint = async (id: string) => {
    setError(null)
    try {
      const detail = await apiClient.getExperiment(id)
      setPrintReport(detail)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load printable summary')
    }
  }

  const handleCompareSelected = async () => {
    if (selectedIds.length < 2) return
    setError(null)
    try {
      const res = await apiClient.compareExperiments(selectedIds)
      setCompared(res.items)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to compare experiments')
    }
  }

  const handleDelete = async (id: string) => {
    setError(null)
    try {
      await apiClient.deleteExperiment(id)
      if (selected?.id === id) setSelected(null)
      if (printReport?.id === id) setPrintReport(null)
      setSelectedIds((prev) => prev.filter((x) => x !== id))
      await loadExperiments()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to delete experiment')
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
      <SectionCard
        title="SQLite Experiment History & Results"
        subtitle={`Stored simulation snapshots (${total} matching records)`}
        action={
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={selectedIds.length < 2}
              onClick={() => void handleCompareSelected()}
            >
              <GitCompare size={14} /> Compare Selected ({selectedIds.length})
            </button>
            <a href={apiClient.getExportCsvUrl()} className="btn btn-secondary">
              <Download size={14} /> Export All CSV
            </a>
            <button type="button" className="btn btn-secondary" onClick={() => void loadExperiments()}>
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
        }
      >
        {/* Filter & Search Bar */}
        <div
          style={{
            display: 'flex',
            gap: '0.75rem',
            flexWrap: 'wrap',
            alignItems: 'center',
            marginBottom: '0.9rem',
          }}
        >
          <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 340 }}>
            <Search
              size={14}
              color="#64748B"
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }}
            />
            <input
              type="search"
              aria-label="Filter saved experiments"
              placeholder="Search name, module, or ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                padding: '0.45rem 0.65rem 0.45rem 2rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-strong)',
                background: '#FFFFFF',
                fontSize: '0.82rem',
              }}
            />
          </div>

          <select
            aria-label="Filter by COA module"
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value as ModuleType | 'all')}
            style={{
              padding: '0.45rem 0.65rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-strong)',
              background: '#FFFFFF',
              fontSize: '0.82rem',
            }}
          >
            <option value="all">All Modules</option>
            <option value="unified">Unified 6-Module</option>
            <option value="cache">Cache Memory</option>
            <option value="virtual_memory">Virtual Memory</option>
            <option value="floating_point">IEEE 754 Arithmetic</option>
            <option value="io_controller">I/O &amp; DMA</option>
            <option value="parallel">Parallel Processing</option>
            <option value="workload">Workload Traces</option>
          </select>
        </div>

        {error && <div className="error-banner" style={{ marginBottom: '0.75rem' }}>{error}</div>}

        {loading ? (
          <div style={{ color: 'var(--text-secondary)', padding: '1rem 0' }}>
            Loading SQLite experiment records...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="empty-state">
            No matching experiments saved yet. Enable &ldquo;Save to SQLite&rdquo; in Workload Generator,
            any COA Lab, or Performance Analytics to persist simulation runs.
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Cmp</th>
                  <th>Name</th>
                  <th>Module</th>
                  <th>Seed</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((exp) => (
                  <tr key={exp.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${exp.name} for comparison`}
                        checked={selectedIds.includes(exp.id)}
                        onChange={() => toggleSelect(exp.id)}
                      />
                    </td>
                    <td style={{ fontWeight: 600 }}>{exp.name}</td>
                    <td className="mono">{exp.module}</td>
                    <td className="mono">{exp.seed}</td>
                    <td>
                      <StatusBadge tone={exp.status === 'completed' ? 'ok' : 'info'}>
                        {exp.status}
                      </StatusBadge>
                    </td>
                    <td className="mono" style={{ fontSize: '0.75rem' }}>
                      {new Date(exp.created_at).toLocaleString()}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '0.26rem 0.55rem', fontSize: '0.74rem' }}
                          onClick={() => void handleInspect(exp.id)}
                        >
                          Inspect
                        </button>
                        <a
                          href={apiClient.getExportCsvUrl(exp.id)}
                          className="btn btn-secondary"
                          style={{ padding: '0.26rem 0.55rem', fontSize: '0.74rem' }}
                        >
                          CSV
                        </a>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '0.26rem 0.55rem', fontSize: '0.74rem' }}
                          onClick={() => void handleOpenPrint(exp.id)}
                        >
                          <Printer size={12} /> Report
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger"
                          style={{ padding: '0.26rem 0.5rem', fontSize: '0.74rem' }}
                          onClick={() => void handleDelete(exp.id)}
                          aria-label={`Delete ${exp.name}`}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {compared.length >= 2 && (
        <SectionCard title="Side-by-Side Experiment Comparison" subtitle="Persisted SQLite result columns">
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
                    'L2 Hit Ratio',
                    (c: ExperimentDetailResponse) =>
                      c.results[0]?.l2_hit_ratio != null
                        ? `${(c.results[0].l2_hit_ratio * 100).toFixed(2)}%`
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

      {selected && (
        <SectionCard
          title={`Experiment Detail: ${selected.name}`}
          subtitle={`ID: ${selected.id} • Module: ${selected.module} • Seed: ${selected.seed}`}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Hub metrics recorded: {selected.hub_metrics.length} • Result snapshots: {selected.results.length}
            </div>
            {selected.hub_metrics.length > 0 && (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Hub</th>
                      <th>Bookings</th>
                      <th>Memory Ops</th>
                      <th>I/O Bytes</th>
                      <th>Avg Fare (INR)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.hub_metrics.map((h) => (
                      <tr key={h.id}>
                        <td className="mono">{h.hub_code}</td>
                        <td className="mono">{h.booking_count}</td>
                        <td className="mono">{h.memory_accesses}</td>
                        <td className="mono">{h.io_bytes}</td>
                        <td className="mono">{h.avg_fare_inr.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {selected.results.length > 0 && (
              <pre
                className="mono"
                style={{
                  fontSize: '0.74rem',
                  background: 'var(--bg-surface-alt)',
                  padding: '0.85rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-subtle)',
                  overflowX: 'auto',
                  maxHeight: 280,
                }}
              >
                {JSON.stringify(selected.results[0].metrics, null, 2)}
              </pre>
            )}
          </div>
        </SectionCard>
      )}

      {printReport && (
        <SectionCard
          title={`Printable Experiment Report: ${printReport.name}`}
          subtitle={`ID: ${printReport.id} • Created: ${new Date(printReport.created_at).toLocaleString()}`}
          action={
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <button type="button" className="btn btn-primary" onClick={() => window.print()}>
                <Printer size={14} /> Print Report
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
              fontSize: '0.74rem',
              background: 'var(--bg-surface-alt)',
              padding: '0.85rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-subtle)',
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
