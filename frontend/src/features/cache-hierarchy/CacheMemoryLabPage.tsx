import { useEffect, useState, type FormEvent } from 'react'
import { Cpu, Layers, Play, Pause, RotateCcw, SkipForward } from 'lucide-react'
import { apiClient } from '../../api/client'
import { COABarChart } from '../../components/charts/COABarChart'
import { COADonutBreakdown } from '../../components/charts/COADonutBreakdown'
import { MetricCard } from '../../components/common/MetricCard'
import { SectionCard } from '../../components/common/SectionCard'
import { StatusBadge } from '../../components/common/StatusBadge'
import type {
  CacheComparisonResponse,
  CacheConfig,
  CacheSimulationResult,
  MappingPolicy,
  ReplacementPolicy,
  WorkloadConfig,
  WorkloadPattern,
  WritePolicy,
} from '../../types/api'

const DEFAULT_WORKLOAD: WorkloadConfig = {
  seed: 42,
  booking_count: 150,
  pattern: 'mixed',
  base_virtual_address: 0x10000000,
  working_set_pages: 64,
  page_size_bytes: 4096,
  thread_count: 4,
  preview_limit: 60,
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
  private_l1_per_thread: false,
  random_seed: 42,
}

function to32BitSegments(address: number, tagBits: number, indexBits: number, offsetBits: number) {
  const bin = (address >>> 0).toString(2).padStart(32, '0')
  return {
    tagBin: bin.slice(0, tagBits),
    indexBin: indexBits > 0 ? bin.slice(tagBits, tagBits + indexBits) : '',
    offsetBin: offsetBits > 0 ? bin.slice(tagBits + indexBits) : '',
  }
}

export function CacheMemoryLabPage() {
  const [workload, setWorkload] = useState<WorkloadConfig>(DEFAULT_WORKLOAD)
  const [cache, setCache] = useState<CacheConfig>(DEFAULT_CACHE)
  const [persist, setPersist] = useState(false)
  const [experimentName, setExperimentName] = useState('')

  const [result, setResult] = useState<CacheSimulationResult | null>(null)
  const [comparison, setComparison] = useState<CacheComparisonResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [comparing, setComparing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [activeStepIdx, setActiveStepIdx] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [inspectHex, setInspectHex] = useState('0x100003E4')

  useEffect(() => {
    if (!isPlaying || !result || result.trace_sample.length === 0) return
    const timer = window.setInterval(() => {
      setActiveStepIdx((prev) => {
        if (prev + 1 >= result.trace_sample.length) {
          setIsPlaying(false)
          return prev
        }
        return prev + 1
      })
    }, 650)
    return () => window.clearInterval(timer)
  }, [isPlaying, result])

  const runSimulation = async (e?: FormEvent) => {
    e?.preventDefault()
    setLoading(true)
    setError(null)
    setIsPlaying(false)
    try {
      const res = await apiClient.simulateCache({
        workload,
        cache,
        trace_limit: 60,
        persist,
        experiment_name: experimentName.trim() || null,
      })
      setResult(res)
      setActiveStepIdx(0)
      if (res.trace_sample.length > 0) {
        setInspectHex(res.trace_sample[0].address_hex)
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Cache simulation failed')
    } finally {
      setLoading(false)
    }
  }

  const runComparison = async () => {
    setComparing(true)
    setError(null)
    try {
      const cmp = await apiClient.compareCache({
        workload,
        variants: [
          {
            label: 'Direct Mapped',
            cache: { ...cache, l1: { ...cache.l1, mapping_policy: 'direct_mapped', associativity: 1 } },
          },
          {
            label: '2-Way SA',
            cache: { ...cache, l1: { ...cache.l1, mapping_policy: 'set_associative', associativity: 2 } },
          },
          {
            label: '4-Way SA',
            cache: { ...cache, l1: { ...cache.l1, mapping_policy: 'set_associative', associativity: 4 } },
          },
          {
            label: 'Fully Assoc',
            cache: { ...cache, l1: { ...cache.l1, mapping_policy: 'fully_associative' } },
          },
        ],
      })
      setComparison(cmp)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Cache comparison failed')
    } finally {
      setComparing(false)
    }
  }

  const activeStep = result?.trace_sample[activeStepIdx] ?? null
  const parsedInspectAddr = Number.parseInt(inspectHex, 16)
  const effectiveAddr = Number.isNaN(parsedInspectAddr)
    ? activeStep?.address ?? 0x100003e4
    : parsedInspectAddr >>> 0

  const tagBits = result?.l1.tag_bits ?? 20
  const indexBits = result?.l1.index_bits ?? 7
  const offsetBits = result?.l1.offset_bits ?? 5
  const segs = to32BitSegments(effectiveAddr, tagBits, indexBits, offsetBits)

  const donutSlices = result
    ? [
        { name: 'L1 Hits', value: result.l1.hits, color: '#25B887' },
        { name: 'L2 Hits', value: result.l2.hits, color: '#3978F6' },
        { name: 'RAM Fetches', value: result.l2.misses, color: '#FF765E' },
      ]
    : []

  const comparisonData =
    comparison?.points.map((p) => ({
      name: p.label,
      l1HitPct: Number((p.l1_hit_ratio * 100).toFixed(2)),
      amat: Number(p.amat_cycles.toFixed(2)),
    })) ?? []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
      <div className="grid-metrics">
        <MetricCard
          label="L1 Hit Ratio"
          value={result ? `${(result.l1.hit_ratio * 100).toFixed(2)}%` : '—'}
          subtitle={result ? `${result.l1.hits} hits / ${result.l1.misses} misses` : 'Run simulation'}
          accent="var(--accent-emerald)"
        />
        <MetricCard
          label="L2 Local Hit Ratio"
          value={result ? `${(result.l2.hit_ratio * 100).toFixed(2)}%` : '—'}
          subtitle={result ? `${result.l2.hits} hits / ${result.ram_accesses} RAM accesses` : 'Shared L2'}
          accent="var(--accent-cyan)"
        />
        <MetricCard
          label="AMAT (Cycles)"
          value={result ? result.amat_cycles.toFixed(3) : '—'}
          subtitle={result ? `Est. CPI: ${result.estimated_cpi.toFixed(3)}` : 'Multi-level AMAT'}
          accent="var(--accent-amber)"
        />
        <MetricCard
          label="Write-Backs / Evictions"
          value={result ? `${result.l1.write_backs + result.l2.write_backs} / ${result.l1.evictions + result.l2.evictions}` : '—'}
          subtitle={result ? `Total cycles: ${result.total_execution_cycles.toLocaleString()}` : 'L1 + L2 totals'}
          accent="var(--accent-rose)"
        />
      </div>

      <div className="grid-two-col">
        <SectionCard
          title="Cache Memory Hierarchy Configuration"
          subtitle="Configure L1, shared L2, RAM latencies, mapping, replacement & write policy"
          action={<StatusBadge tone="info">Module 1</StatusBadge>}
        >
          <form onSubmit={runSimulation} style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="cache-seed">Seed</label>
                <input
                  id="cache-seed"
                  type="number"
                  min={0}
                  value={workload.seed}
                  onChange={(e) => setWorkload({ ...workload, seed: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="cache-bookings">Bookings</label>
                <input
                  id="cache-bookings"
                  type="number"
                  min={1}
                  max={10000}
                  value={workload.booking_count}
                  onChange={(e) => setWorkload({ ...workload, booking_count: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="cache-pattern">Workload Pattern</label>
                <select
                  id="cache-pattern"
                  value={workload.pattern}
                  onChange={(e) => setWorkload({ ...workload, pattern: e.target.value as WorkloadPattern })}
                >
                  <option value="mixed">Mixed Ticketing</option>
                  <option value="tatkal_burst">Tatkal Burst</option>
                  <option value="sequential_scan">Sequential Scan</option>
                  <option value="random_pnr">Random PNR</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="cache-threads">Threads</label>
                <select
                  id="cache-threads"
                  value={workload.thread_count}
                  onChange={(e) => setWorkload({ ...workload, thread_count: Number(e.target.value) })}
                >
                  <option value={1}>1</option>
                  <option value={2}>2</option>
                  <option value={4}>4</option>
                  <option value={8}>8</option>
                </select>
              </div>
            </div>

            <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--accent-cyan)' }}>
              L1 Cache Parameters
            </div>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="l1-size">L1 Size (KB)</label>
                <select
                  id="l1-size"
                  value={cache.l1.size_kb}
                  onChange={(e) => setCache({ ...cache, l1: { ...cache.l1, size_kb: Number(e.target.value) } })}
                >
                  {[1, 2, 4, 8, 16, 32, 64, 128].map((sz) => (
                    <option key={sz} value={sz}>{sz} KB</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="l1-block">L1 Block (B)</label>
                <select
                  id="l1-block"
                  value={cache.l1.block_size_bytes}
                  onChange={(e) =>
                    setCache({ ...cache, l1: { ...cache.l1, block_size_bytes: Number(e.target.value) } })
                  }
                >
                  {[16, 32, 64, 128].map((b) => (
                    <option key={b} value={b}>{b} B</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="l1-map">Mapping</label>
                <select
                  id="l1-map"
                  value={cache.l1.mapping_policy}
                  onChange={(e) =>
                    setCache({
                      ...cache,
                      l1: { ...cache.l1, mapping_policy: e.target.value as MappingPolicy },
                    })
                  }
                >
                  <option value="direct_mapped">Direct Mapped</option>
                  <option value="set_associative">Set Associative</option>
                  <option value="fully_associative">Fully Associative</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="l1-assoc">Associativity</label>
                <select
                  id="l1-assoc"
                  value={cache.l1.associativity}
                  disabled={cache.l1.mapping_policy !== 'set_associative'}
                  onChange={(e) =>
                    setCache({ ...cache, l1: { ...cache.l1, associativity: Number(e.target.value) } })
                  }
                >
                  {[2, 4, 8, 16].map((w) => (
                    <option key={w} value={w}>{w}-way</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="l1-repl">Replacement</label>
                <select
                  id="l1-repl"
                  value={cache.l1.replacement_policy}
                  onChange={(e) =>
                    setCache({
                      ...cache,
                      l1: { ...cache.l1, replacement_policy: e.target.value as ReplacementPolicy },
                    })
                  }
                >
                  <option value="lru">LRU</option>
                  <option value="fifo">FIFO</option>
                  <option value="random">Random (Seeded)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="l1-write">Write Policy</label>
                <select
                  id="l1-write"
                  value={cache.l1.write_policy}
                  onChange={(e) =>
                    setCache({
                      ...cache,
                      l1: { ...cache.l1, write_policy: e.target.value as WritePolicy },
                    })
                  }
                >
                  <option value="write_back">Write-Back</option>
                  <option value="write_through">Write-Through</option>
                </select>
              </div>
            </div>

            <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--accent-indigo)' }}>
              Shared L2 &amp; Main Memory Parameters
            </div>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="l2-size">L2 Size (KB)</label>
                <select
                  id="l2-size"
                  value={cache.l2.size_kb}
                  onChange={(e) => setCache({ ...cache, l2: { ...cache.l2, size_kb: Number(e.target.value) } })}
                >
                  {[32, 64, 128, 256, 512, 1024].map((sz) => (
                    <option key={sz} value={sz}>{sz} KB</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="l2-latency">L2 Hit (Cycles)</label>
                <input
                  id="l2-latency"
                  type="number"
                  min={1}
                  max={100}
                  value={cache.l2.hit_latency_cycles}
                  onChange={(e) =>
                    setCache({
                      ...cache,
                      l2: { ...cache.l2, hit_latency_cycles: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="ram-latency">RAM Penalty (Cycles)</label>
                <input
                  id="ram-latency"
                  type="number"
                  min={10}
                  max={2000}
                  value={cache.ram_latency_cycles}
                  onChange={(e) => setCache({ ...cache, ram_latency_cycles: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="l1-private">L1 Topology</label>
                <select
                  id="l1-private"
                  value={cache.private_l1_per_thread ? 'private' : 'shared'}
                  onChange={(e) =>
                    setCache({ ...cache, private_l1_per_thread: e.target.value === 'private' })
                  }
                >
                  <option value="shared">Unified L1</option>
                  <option value="private">Private L1 per Thread</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                <input type="checkbox" checked={persist} onChange={(e) => setPersist(e.target.checked)} />
                Save to SQLite
              </label>
              {persist && (
                <input
                  type="text"
                  placeholder="Experiment name (optional)"
                  value={experimentName}
                  onChange={(e) => setExperimentName(e.target.value)}
                  style={{
                    background: 'var(--bg-surface-alt)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border-strong)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '0.35rem 0.6rem',
                    fontSize: '0.8rem',
                  }}
                />
              )}
            </div>

            {error && <div style={{ color: 'var(--accent-rose)', fontSize: '0.82rem' }}>{error}</div>}

            <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap' }}>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? 'Simulating...' : 'Run Cache Simulation'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={comparing}
                onClick={() => void runComparison()}
              >
                {comparing ? 'Comparing...' : 'Compare Mapping Policies'}
              </button>
            </div>
          </form>
        </SectionCard>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
          <SectionCard
            title="L1 → L2 → RAM Animated Access Flow"
            subtitle={
              activeStep
                ? `Step ${activeStep.step} (T${activeStep.thread_id} ${activeStep.op}) • ${activeStep.address_hex} • ${activeStep.access_cycles} cycles`
                : 'Run simulation to animate memory lookups'
            }
            action={
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.32rem 0.6rem' }}
                  disabled={!result}
                  onClick={() => setIsPlaying((p) => !p)}
                  aria-label={isPlaying ? 'Pause trace playback' : 'Play trace playback'}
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
                      result && i + 1 < result.trace_sample.length ? i + 1 : i,
                    )
                  }
                  aria-label="Next step"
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
                  aria-label="Reset playback"
                >
                  <RotateCcw size={14} />
                </button>
              </div>
            }
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                gap: '0.65rem',
                alignItems: 'center',
              }}
            >
              <div
                style={{
                  padding: '0.85rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--accent-indigo)',
                  background: 'rgba(129, 140, 248, 0.1)',
                  textAlign: 'center',
                }}
              >
                <Cpu size={18} style={{ marginBottom: 4, color: 'var(--accent-indigo)' }} />
                <div style={{ fontSize: '0.78rem', fontWeight: 600 }}>Booking Core</div>
                <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                  {activeStep ? `T${activeStep.thread_id} ${activeStep.op}` : 'Idle'}
                </div>
              </div>

              <div
                style={{
                  padding: '0.85rem',
                  borderRadius: 'var(--radius-md)',
                  border: `1px solid ${activeStep?.l1_hit ? 'var(--accent-emerald)' : activeStep ? 'var(--accent-rose)' : 'var(--border-strong)'}`,
                  background: activeStep?.l1_hit
                    ? 'rgba(52, 211, 153, 0.16)'
                    : 'var(--bg-surface-alt)',
                  textAlign: 'center',
                  transition: 'all 0.2s ease',
                }}
              >
                <Layers size={18} style={{ marginBottom: 4, color: 'var(--accent-emerald)' }} />
                <div style={{ fontSize: '0.78rem', fontWeight: 600 }}>L1 ({cache.l1.size_kb} KB)</div>
                <div className="mono" style={{ fontSize: '0.72rem' }}>
                  {activeStep ? (activeStep.l1_hit ? 'HIT' : 'MISS') : `${cache.l1.hit_latency_cycles}c`}
                </div>
              </div>

              <div
                style={{
                  padding: '0.85rem',
                  borderRadius: 'var(--radius-md)',
                  border: `1px solid ${activeStep?.l2_hit ? 'var(--accent-cyan)' : activeStep && !activeStep.l1_hit ? 'var(--accent-rose)' : 'var(--border-strong)'}`,
                  background: activeStep?.l2_hit
                    ? 'rgba(34, 211, 238, 0.16)'
                    : 'var(--bg-surface-alt)',
                  textAlign: 'center',
                  transition: 'all 0.2s ease',
                }}
              >
                <Layers size={18} style={{ marginBottom: 4, color: 'var(--accent-cyan)' }} />
                <div style={{ fontSize: '0.78rem', fontWeight: 600 }}>L2 ({cache.l2.size_kb} KB)</div>
                <div className="mono" style={{ fontSize: '0.72rem' }}>
                  {activeStep
                    ? activeStep.l1_hit
                      ? 'BYPASSED'
                      : activeStep.l2_hit
                        ? 'HIT'
                        : 'MISS'
                    : `${cache.l2.hit_latency_cycles}c`}
                </div>
              </div>

              <div
                style={{
                  padding: '0.85rem',
                  borderRadius: 'var(--radius-md)',
                  border: `1px solid ${activeStep?.ram_access ? 'var(--accent-amber)' : 'var(--border-strong)'}`,
                  background: activeStep?.ram_access
                    ? 'rgba(251, 191, 36, 0.16)'
                    : 'var(--bg-surface-alt)',
                  textAlign: 'center',
                  transition: 'all 0.2s ease',
                }}
              >
                <div style={{ fontSize: '0.78rem', fontWeight: 600 }}>Main RAM</div>
                <div className="mono" style={{ fontSize: '0.72rem' }}>
                  {activeStep ? (activeStep.ram_access ? 'FETCH' : 'IDLE') : `${cache.ram_latency_cycles}c`}
                </div>
              </div>
            </div>

            {result && (
              <div
                className="mono"
                style={{
                  marginTop: '0.85rem',
                  padding: '0.65rem 0.8rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-surface-alt)',
                  fontSize: '0.75rem',
                  color: 'var(--text-secondary)',
                }}
              >
                AMAT = {cache.l1.hit_latency_cycles} + {(result.l1.miss_ratio * 100).toFixed(2)}% × ({cache.l2.hit_latency_cycles} + {(result.l2_local_miss_ratio * 100).toFixed(2)}% × {cache.ram_latency_cycles}) = <strong style={{ color: 'var(--accent-amber)' }}>{result.amat_cycles.toFixed(4)} cycles</strong>
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="32-Bit Address Decomposition (TAG | INDEX | OFFSET)"
            subtitle={`L1 Geometry: ${tagBits} Tag bits | ${indexBits} Index bits | ${offsetBits} Offset bits`}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div className="field">
                <label htmlFor="inspect-hex">Inspect 32-bit Hex Address</label>
                <input
                  id="inspect-hex"
                  className="mono"
                  type="text"
                  value={inspectHex}
                  onChange={(e) => setInspectHex(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                <div
                  style={{
                    flex: `${tagBits} 1 120px`,
                    padding: '0.55rem',
                    borderRadius: 'var(--radius-sm)',
                    background: 'rgba(48, 60, 128, 0.1)',
                    border: '1px solid rgba(48, 60, 128, 0.35)',
                  }}
                >
                  <div style={{ fontSize: '0.7rem', color: 'var(--navy-secondary)', fontWeight: 700 }}>
                    TAG ({tagBits}b)
                  </div>
                  <div className="mono" style={{ fontSize: '0.74rem', wordBreak: 'break-all' }}>
                    {segs.tagBin}
                  </div>
                </div>

                {indexBits > 0 && (
                  <div
                    style={{
                      flex: `${indexBits} 1 70px`,
                      padding: '0.55rem',
                      borderRadius: 'var(--radius-sm)',
                      background: 'rgba(57, 120, 246, 0.12)',
                      border: '1px solid rgba(57, 120, 246, 0.38)',
                    }}
                  >
                    <div style={{ fontSize: '0.7rem', color: 'var(--ink-blue)', fontWeight: 700 }}>
                      INDEX ({indexBits}b)
                    </div>
                    <div className="mono" style={{ fontSize: '0.74rem', wordBreak: 'break-all' }}>
                      {segs.indexBin}
                    </div>
                  </div>
                )}

                <div
                  style={{
                    flex: `${offsetBits} 1 60px`,
                    padding: '0.55rem',
                    borderRadius: 'var(--radius-sm)',
                    background: 'rgba(245, 166, 35, 0.14)',
                    border: '1px solid rgba(245, 166, 35, 0.42)',
                  }}
                >
                  <div style={{ fontSize: '0.7rem', color: 'var(--ink-amber)', fontWeight: 700 }}>
                    OFFSET ({offsetBits}b)
                  </div>
                  <div className="mono" style={{ fontSize: '0.74rem', wordBreak: 'break-all' }}>
                    {segs.offsetBin}
                  </div>
                </div>
              </div>
            </div>
          </SectionCard>
        </div>
      </div>

      <div className="grid-two-col">
        <SectionCard title="Hit / Miss Distribution" subtitle="Actual simulated L1, L2, and RAM outcomes">
          <COADonutBreakdown slices={donutSlices} />
        </SectionCard>

        <SectionCard
          title="Mapping Policy Comparison"
          subtitle="Click 'Compare Mapping Policies' to sweep Direct / 2-Way / 4-Way / Fully Associative"
        >
          {comparisonData.length > 0 ? (
            <COABarChart
              data={comparisonData}
              xKey="name"
              series={[
                { dataKey: 'l1HitPct', name: 'L1 Hit %', color: '#25B887' },
                { dataKey: 'amat', name: 'AMAT (Cycles)', color: '#F5A623' },
              ]}
            />
          ) : (
            <div style={{ padding: '3rem 1rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
              Run &ldquo;Compare Mapping Policies&rdquo; to plot real sweep results.
            </div>
          )}
        </SectionCard>
      </div>

      {result && (
        <SectionCard
          title="Memory Access Trace Sample"
          subtitle={`Showing ${result.trace_sample.length} of ${result.total_accesses.toLocaleString()} physical/cache accesses`}
        >
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Step</th>
                  <th>Op</th>
                  <th>Address</th>
                  <th>Tag</th>
                  <th>Set</th>
                  <th>Offset</th>
                  <th>Outcome</th>
                  <th>Cycles</th>
                </tr>
              </thead>
              <tbody>
                {result.trace_sample.slice(0, 15).map((step, i) => (
                  <tr
                    key={step.step}
                    onClick={() => {
                      setActiveStepIdx(i)
                      setInspectHex(step.address_hex)
                    }}
                    style={{
                      cursor: 'pointer',
                      background: i === activeStepIdx ? 'rgba(34, 211, 238, 0.08)' : undefined,
                    }}
                  >
                    <td className="mono">{step.step}</td>
                    <td className="mono">{step.op}</td>
                    <td className="mono">{step.address_hex}</td>
                    <td className="mono">{step.tag_hex}</td>
                    <td className="mono">{step.set_index}</td>
                    <td className="mono">{step.offset}</td>
                    <td>
                      <StatusBadge
                        tone={step.l1_hit ? 'ok' : step.l2_hit ? 'info' : 'error'}
                      >
                        {step.l1_hit ? 'L1 HIT' : step.l2_hit ? 'L2 HIT' : 'RAM MISS'}
                      </StatusBadge>
                    </td>
                    <td className="mono">{step.access_cycles}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}
    </div>
  )
}
