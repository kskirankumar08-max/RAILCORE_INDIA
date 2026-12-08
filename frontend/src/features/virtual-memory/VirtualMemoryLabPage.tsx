import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, Pause, Play, RotateCcw, SkipForward } from 'lucide-react'
import { apiClient } from '../../api/client'
import { COABarChart } from '../../components/charts/COABarChart'
import { MetricCard } from '../../components/common/MetricCard'
import { SectionCard } from '../../components/common/SectionCard'
import { StatusBadge } from '../../components/common/StatusBadge'
import type {
  CacheConfig,
  IOMode,
  MemoryPipelineResult,
  PageReplacementPolicy,
  VirtualMemoryComparisonResponse,
  VirtualMemoryConfig,
  VirtualMemoryResult,
  WorkloadConfig,
  WorkloadPattern,
} from '../../types/api'

const IO_MODE_LABELS: Record<IOMode, string> = {
  dma_cycle_stealing: 'DMA Cycle Stealing',
  dma_burst: 'DMA Burst',
  interrupt_driven: 'Interrupt-Driven I/O',
  programmed_io: 'Programmed I/O',
}

const DEFAULT_WORKLOAD: WorkloadConfig = {
  seed: 42,
  booking_count: 150,
  pattern: 'random_pnr',
  base_virtual_address: 0x10000000,
  working_set_pages: 64,
  page_size_bytes: 4096,
  thread_count: 4,
  preview_limit: 60,
}

const DEFAULT_VM: VirtualMemoryConfig = {
  page_size_bytes: 4096,
  physical_frames: 32,
  tlb_entries: 16,
  replacement_policy: 'lru',
  tlb_replacement_policy: 'lru',
  tlb_hit_cycles: 1,
  page_table_walk_cycles: 25,
  page_fault_penalty_cycles: 5000,
  use_io_storage_model: false,
  page_fault_io_mode: 'dma_cycle_stealing',
}

const DEFAULT_CACHE_FOR_PIPELINE: CacheConfig = {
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
  private_l1_per_thread: false,
  random_seed: 42,
}

export function VirtualMemoryLabPage() {
  const [workload, setWorkload] = useState<WorkloadConfig>(DEFAULT_WORKLOAD)
  const [vm, setVm] = useState<VirtualMemoryConfig>(DEFAULT_VM)
  const [persist, setPersist] = useState(false)

  const [result, setResult] = useState<VirtualMemoryResult | null>(null)
  const [comparison, setComparison] = useState<VirtualMemoryComparisonResponse | null>(null)
  const [pipelineResult, setPipelineResult] = useState<MemoryPipelineResult | null>(null)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activeStepIdx, setActiveStepIdx] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)

  useEffect(() => {
    if (!isPlaying || !result || result.translation_trace_sample.length === 0) return
    const timer = window.setInterval(() => {
      setActiveStepIdx((prev) => {
        if (prev + 1 >= result.translation_trace_sample.length) {
          setIsPlaying(false)
          return prev
        }
        return prev + 1
      })
    }, 700)
    return () => window.clearInterval(timer)
  }, [isPlaying, result])

  const handleRunVM = async (e?: FormEvent) => {
    e?.preventDefault()
    setLoading(true)
    setError(null)
    setIsPlaying(false)
    try {
      const res = await apiClient.simulateVirtualMemory({
        workload,
        vm,
        trace_limit: 60,
        persist,
      })
      setResult(res)
      setActiveStepIdx(0)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Virtual memory simulation failed')
    } finally {
      setLoading(false)
    }
  }

  const handleCompareFifoLru = async () => {
    setLoading(true)
    setError(null)
    try {
      const cmp = await apiClient.compareVirtualMemory({ workload, vm, trace_limit: 20 })
      setComparison(cmp)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'FIFO vs LRU comparison failed')
    } finally {
      setLoading(false)
    }
  }

  const handleRunPipeline = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await apiClient.simulateMemoryPipeline({
        workload,
        vm,
        cache: DEFAULT_CACHE_FOR_PIPELINE,
        trace_limit: 40,
        persist,
      })
      setPipelineResult(res)
      setResult(res.virtual_memory)
      setActiveStepIdx(0)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'VA -> PA -> Cache pipeline failed')
    } finally {
      setLoading(false)
    }
  }

  const activeStep = result?.translation_trace_sample[activeStepIdx] ?? null

  const compareChartData = comparison
    ? [
        {
          policy: 'FIFO',
          pageFaults: comparison.fifo.page_faults,
          evictions: comparison.fifo.frame_evictions,
          tlbHits: comparison.fifo.tlb_hits,
        },
        {
          policy: 'LRU',
          pageFaults: comparison.lru.page_faults,
          evictions: comparison.lru.frame_evictions,
          tlbHits: comparison.lru.tlb_hits,
        },
      ]
    : []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
      <div className="grid-metrics">
        <MetricCard
          label="TLB Hit Ratio"
          value={result ? `${(result.tlb_hit_ratio * 100).toFixed(2)}%` : '—'}
          subtitle={result ? `${result.tlb_hits} hits / ${result.tlb_misses} misses` : 'Run VM simulation'}
          accent="var(--accent-cyan)"
        />
        <MetricCard
          label="Page Faults"
          value={result ? result.page_faults : '—'}
          subtitle={
            result
              ? `Fault rate: ${(result.page_fault_rate * 100).toFixed(2)}%`
              : 'Demand paging'
          }
          accent="var(--accent-rose)"
        />
        <MetricCard
          label="Frame / Dirty Evictions"
          value={result ? `${result.frame_evictions} / ${result.dirty_evictions}` : '—'}
          subtitle={result ? `PT hits: ${result.page_table_hits}` : 'Physical frame table'}
          accent="var(--accent-amber)"
        />
        <MetricCard
          label="Effective Access Time"
          value={
            pipelineResult
              ? `${pipelineResult.combined_emat_cycles.toFixed(2)}c`
              : result
                ? `${result.effective_access_time_cycles.toFixed(2)}c`
                : '—'
          }
          subtitle={
            pipelineResult
              ? 'Combined VA→PA→Cache EMAT'
              : 'Avg VM translation time'
          }
          accent="var(--accent-emerald)"
        />
      </div>

      <div className="grid-two-col">
        <SectionCard
          title="Virtual Memory & TLB Configuration"
          subtitle="Configure page size, physical frames, TLB capacity, and FIFO/LRU replacement"
          action={<StatusBadge tone="info">Module 2</StatusBadge>}
        >
          <form onSubmit={handleRunVM} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="vm-seed">Seed</label>
                <input
                  id="vm-seed"
                  type="number"
                  min={0}
                  value={workload.seed}
                  onChange={(e) => setWorkload({ ...workload, seed: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="vm-bookings">Bookings</label>
                <input
                  id="vm-bookings"
                  type="number"
                  min={1}
                  max={10000}
                  value={workload.booking_count}
                  onChange={(e) => setWorkload({ ...workload, booking_count: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="vm-pattern">Workload Pattern</label>
                <select
                  id="vm-pattern"
                  value={workload.pattern}
                  onChange={(e) => setWorkload({ ...workload, pattern: e.target.value as WorkloadPattern })}
                >
                  <option value="random_pnr">Random PNR (High Churn)</option>
                  <option value="mixed">Mixed Ticketing</option>
                  <option value="tatkal_burst">Tatkal Burst</option>
                  <option value="sequential_scan">Sequential Scan</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="vm-wset">Working Set Pages</label>
                <input
                  id="vm-wset"
                  type="number"
                  min={4}
                  max={1024}
                  value={workload.working_set_pages}
                  onChange={(e) =>
                    setWorkload({ ...workload, working_set_pages: Number(e.target.value) })
                  }
                />
              </div>
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="vm-pagesize">Page Size</label>
                <select
                  id="vm-pagesize"
                  value={vm.page_size_bytes}
                  onChange={(e) => {
                    const ps = Number(e.target.value)
                    setVm({ ...vm, page_size_bytes: ps })
                    setWorkload({ ...workload, page_size_bytes: ps })
                  }}
                >
                  {[1024, 2048, 4096, 8192, 16384].map((p) => (
                    <option key={p} value={p}>{p / 1024} KB</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="vm-frames">Physical Frames</label>
                <input
                  id="vm-frames"
                  type="number"
                  min={2}
                  max={512}
                  value={vm.physical_frames}
                  onChange={(e) => setVm({ ...vm, physical_frames: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="vm-tlb">TLB Entries</label>
                <input
                  id="vm-tlb"
                  type="number"
                  min={2}
                  max={256}
                  value={vm.tlb_entries}
                  onChange={(e) => setVm({ ...vm, tlb_entries: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="vm-policy">Page Replacement</label>
                <select
                  id="vm-policy"
                  value={vm.replacement_policy}
                  onChange={(e) =>
                    setVm({ ...vm, replacement_policy: e.target.value as PageReplacementPolicy })
                  }
                >
                  <option value="lru">LRU</option>
                  <option value="fifo">FIFO</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="vm-tlb-policy">TLB Replacement</label>
                <select
                  id="vm-tlb-policy"
                  value={vm.tlb_replacement_policy}
                  onChange={(e) =>
                    setVm({ ...vm, tlb_replacement_policy: e.target.value as PageReplacementPolicy })
                  }
                >
                  <option value="lru">LRU</option>
                  <option value="fifo">FIFO</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="vm-pf-penalty">
                  Page Fault Penalty {vm.use_io_storage_model ? '(Replaced by I/O)' : ''}
                </label>
                <input
                  id="vm-pf-penalty"
                  type="number"
                  min={100}
                  max={100000}
                  disabled={Boolean(vm.use_io_storage_model)}
                  value={vm.page_fault_penalty_cycles}
                  onChange={(e) =>
                    setVm({ ...vm, page_fault_penalty_cycles: Number(e.target.value) })
                  }
                />
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.55rem',
                padding: '0.7rem 0.85rem',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-surface-alt)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', fontWeight: 600 }}>
                <input
                  id="vm-io-storage-toggle"
                  type="checkbox"
                  checked={Boolean(vm.use_io_storage_model)}
                  onChange={(e) => setVm({ ...vm, use_io_storage_model: e.target.checked })}
                />
                Use Secondary-Storage I/O Model for Page Faults
              </label>
              {vm.use_io_storage_model && (
                <div className="field">
                  <label htmlFor="vm-storage-io-mode">Page-Fault Storage I/O Mode</label>
                  <select
                    id="vm-storage-io-mode"
                    value={vm.page_fault_io_mode ?? 'dma_cycle_stealing'}
                    onChange={(e) =>
                      setVm({ ...vm, page_fault_io_mode: e.target.value as IOMode })
                    }
                  >
                    <option value="dma_cycle_stealing">DMA Cycle Stealing</option>
                    <option value="dma_burst">DMA Burst</option>
                    <option value="interrupt_driven">Interrupt-Driven I/O</option>
                    <option value="programmed_io">Programmed I/O</option>
                  </select>
                </div>
              )}
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              <input type="checkbox" checked={persist} onChange={(e) => setPersist(e.target.checked)} />
              Save run to SQLite
            </label>

            {error && <div style={{ color: 'var(--accent-rose)', fontSize: '0.82rem' }}>{error}</div>}

            <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? 'Running...' : 'Run VM Simulation'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={loading}
                onClick={() => void handleCompareFifoLru()}
              >
                Compare FIFO vs LRU
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={loading}
                onClick={() => void handleRunPipeline()}
              >
                Run VA → PA → Cache
              </button>
            </div>
          </form>
        </SectionCard>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
          <SectionCard
            title="Animated VA → PA Address Translation"
            subtitle={
              activeStep
                ? `Step ${activeStep.step} • ${activeStep.translation_cycles} cycles • Offset ${activeStep.offset_hex} preserved`
                : 'Run VM simulation to animate TLB & page table lookups'
            }
            action={
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.32rem 0.6rem' }}
                  disabled={!result}
                  onClick={() => setIsPlaying((p) => !p)}
                  aria-label="Play or pause VM translation"
                >
                  {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.32rem 0.6rem' }}
                  disabled={!result}
                  onClick={() =>
                    setActiveStepIdx((i) =>
                      result && i + 1 < result.translation_trace_sample.length ? i + 1 : i,
                    )
                  }
                  aria-label="Next VM step"
                >
                  <SkipForward size={14} />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.32rem 0.6rem' }}
                  disabled={!result}
                  onClick={() => {
                    setIsPlaying(false)
                    setActiveStepIdx(0)
                  }}
                  aria-label="Reset VM playback"
                >
                  <RotateCcw size={14} />
                </button>
              </div>
            }
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.5rem',
                flexWrap: 'wrap',
              }}
            >
              <div
                style={{
                  flex: '1 1 130px',
                  padding: '0.75rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--accent-indigo)',
                  background: 'rgba(129, 140, 248, 0.12)',
                }}
              >
                <div style={{ fontSize: '0.7rem', color: 'var(--accent-indigo)', fontWeight: 700 }}>
                  VIRTUAL ADDRESS
                </div>
                <div className="mono" style={{ fontSize: '0.84rem', fontWeight: 700 }}>
                  {activeStep ? activeStep.virtual_address_hex : '0x--------'}
                </div>
                <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                  VPN: {activeStep ? activeStep.vpn_hex : '—'} | Off: {activeStep ? activeStep.offset_hex : '—'}
                </div>
              </div>

              <ArrowRight size={16} color="#94a3b8" />

              <div
                style={{
                  flex: '1 1 130px',
                  padding: '0.75rem',
                  borderRadius: 'var(--radius-md)',
                  border: `1px solid ${activeStep?.tlb_hit ? 'var(--accent-emerald)' : activeStep?.page_fault ? 'var(--accent-rose)' : 'var(--accent-amber)'}`,
                  background: activeStep?.tlb_hit
                    ? 'rgba(52, 211, 153, 0.14)'
                    : activeStep?.page_fault
                      ? 'rgba(251, 113, 133, 0.14)'
                      : 'var(--bg-surface-alt)',
                }}
              >
                <div style={{ fontSize: '0.7rem', fontWeight: 700 }}>MMU / TLB LOOKUP</div>
                <div className="mono" style={{ fontSize: '0.82rem', fontWeight: 700 }}>
                  {activeStep
                    ? activeStep.tlb_hit
                      ? 'TLB HIT'
                      : activeStep.page_fault
                        ? 'PAGE FAULT'
                        : 'PT WALK HIT'
                    : 'IDLE'}
                </div>
                <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                  PFN: {activeStep ? activeStep.pfn : '—'}
                </div>
              </div>

              <ArrowRight size={16} color="#94a3b8" />

              <div
                style={{
                  flex: '1 1 130px',
                  padding: '0.75rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--accent-cyan)',
                  background: 'rgba(34, 211, 238, 0.12)',
                }}
              >
                <div style={{ fontSize: '0.7rem', color: 'var(--accent-cyan)', fontWeight: 700 }}>
                  PHYSICAL ADDRESS
                </div>
                <div className="mono" style={{ fontSize: '0.84rem', fontWeight: 700 }}>
                  {activeStep ? activeStep.physical_address_hex : '0x--------'}
                </div>
                <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--accent-emerald)' }}>
                  {activeStep ? `Offset ${activeStep.offset_hex} preserved` : 'PFN + Offset'}
                </div>
              </div>
            </div>

            {result && (
              <div
                style={{
                  marginTop: '0.9rem',
                  padding: '0.75rem 0.9rem',
                  borderRadius: 'var(--radius-sm)',
                  background: result.storage_model_enabled
                    ? 'rgba(57, 120, 246, 0.08)'
                    : 'var(--bg-surface-alt)',
                  border: result.storage_model_enabled
                    ? '1px solid rgba(57, 120, 246, 0.3)'
                    : '1px solid var(--border-subtle)',
                  fontSize: '0.78rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.45rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <strong>Page-Fault Secondary-Storage Activity</strong>
                  <StatusBadge tone={result.storage_model_enabled ? 'info' : 'pending'}>
                    {result.storage_model_enabled && result.storage_io_mode
                      ? IO_MODE_LABELS[result.storage_io_mode]
                      : 'Static Fault Penalty'}
                  </StatusBadge>
                </div>
                {result.storage_model_enabled ? (
                  <>
                    <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                      <span>
                        Page-Fault Storage Transfers:{' '}
                        <strong className="mono">{result.page_fault_storage_transfers ?? 0}</strong>
                      </span>
                      <span>
                        Storage Elapsed Cycles:{' '}
                        <strong className="mono">
                          {(result.page_fault_storage_elapsed_cycles ?? 0).toLocaleString()}
                        </strong>
                      </span>
                      <span>
                        Storage CPU Busy Cycles:{' '}
                        <strong className="mono">
                          {(result.page_fault_storage_cpu_busy_cycles ?? 0).toLocaleString()}
                        </strong>
                      </span>
                    </div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                      Simulated secondary-storage activity via Python I/O controller — not a real disk operation.
                    </div>
                  </>
                ) : (
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                    Static penalty mode ({vm.page_fault_penalty_cycles.toLocaleString()} cycles/fault). Enable Page-Fault Secondary-Storage I/O Model to route page swaps through IOControllerSimulator.
                  </div>
                )}
              </div>
            )}

            {pipelineResult && (
              <div
                style={{
                  marginTop: '0.9rem',
                  padding: '0.7rem 0.85rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'rgba(52, 211, 153, 0.1)',
                  border: '1px solid rgba(52, 211, 153, 0.35)',
                  fontSize: '0.78rem',
                }}
              >
                <strong>Integrated VA → PA → Cache Verified:</strong> Offset preserved across all{' '}
                {pipelineResult.virtual_memory.total_translations} accesses:{' '}
                <span className="mono">{String(pipelineResult.offset_preserved_all)}</span> • L1 Hit:{' '}
                <span className="mono">{(pipelineResult.cache.l1.hit_ratio * 100).toFixed(2)}%</span> •
                Combined EMAT: <span className="mono">{pipelineResult.combined_emat_cycles.toFixed(2)} cycles</span>
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="FIFO vs LRU Page Replacement Comparison"
            subtitle="Identical workload trace evaluated under FIFO and LRU"
          >
            {compareChartData.length > 0 ? (
              <COABarChart
                data={compareChartData}
                xKey="policy"
                series={[
                  { dataKey: 'pageFaults', name: 'Page Faults', color: '#FF765E' },
                  { dataKey: 'evictions', name: 'Frame Evictions', color: '#F5A623' },
                  { dataKey: 'tlbHits', name: 'TLB Hits', color: '#3978F6' },
                ]}
              />
            ) : (
              <div style={{ padding: '2.5rem 1rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                Click &ldquo;Compare FIFO vs LRU&rdquo; to compare page fault behavior.
              </div>
            )}
          </SectionCard>
        </div>
      </div>

      {result && (
        <div className="grid-two-col">
          <SectionCard
            title={`TLB Snapshot (${result.tlb_snapshot.length} / ${vm.tlb_entries} entries)`}
            subtitle="Active virtual-to-physical frame translations in TLB"
          >
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>VPN</th>
                    <th>PFN</th>
                    <th>Dirty</th>
                  </tr>
                </thead>
                <tbody>
                  {result.tlb_snapshot.slice(0, 12).map((entry) => (
                    <tr key={entry.vpn}>
                      <td className="mono">{entry.vpn_hex}</td>
                      <td className="mono">{entry.pfn}</td>
                      <td>
                        <StatusBadge tone={entry.dirty ? 'pending' : 'info'}>
                          {entry.dirty ? 'DIRTY' : 'CLEAN'}
                        </StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>

          <SectionCard
            title="Physical Frame Table & Replacement History"
            subtitle={`Showing up to 32 frames (${result.replacement_history.length} fault loads recorded)`}
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(76px, 1fr))',
                gap: '0.45rem',
                marginBottom: '1rem',
              }}
            >
              {result.frame_table_snapshot.slice(0, 32).map((frame) => (
                <div
                  key={frame.pfn}
                  style={{
                    padding: '0.4rem',
                    borderRadius: 'var(--radius-sm)',
                    border: `1px solid ${frame.dirty ? 'var(--accent-amber)' : frame.occupied ? 'var(--accent-cyan)' : 'var(--border-subtle)'}`,
                    background: frame.occupied ? 'rgba(34, 211, 238, 0.08)' : 'var(--bg-surface-alt)',
                    fontSize: '0.7rem',
                  }}
                >
                  <div className="mono" style={{ fontWeight: 700 }}>F{frame.pfn}</div>
                  <div className="mono" style={{ color: 'var(--text-secondary)' }}>
                    {frame.vpn !== null ? `0x${frame.vpn.toString(16).toUpperCase()}` : 'Free'}
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  )
}
