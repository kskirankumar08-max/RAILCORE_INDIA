import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, Cpu, HardDrive, Pause, Play, RotateCcw, SkipForward } from 'lucide-react'
import { apiClient } from '../../api/client'
import { COABarChart } from '../../components/charts/COABarChart'
import { MetricCard } from '../../components/common/MetricCard'
import { SectionCard } from '../../components/common/SectionCard'
import { StatusBadge } from '../../components/common/StatusBadge'
import type { IOComparisonResponse, IOSimulationConfig } from '../../types/api'

const DEFAULT_IO: IOSimulationConfig = {
  transfer_size_bytes: 4096,
  word_size_bytes: 4,
  device_cycles_per_word: 100,
  cpu_setup_cycles: 0,
  isr_overhead_cycles_per_word: 44,
  dma_setup_completion_cycles: 300,
  dma_cycle_steal_cycles_per_word: 1,
  cpu_clock_mhz: 3000.0,
}

const DMA_STAGES = [
  {
    step: '1. CPU → DMA Setup',
    detail: 'CPU writes source/destination address & word count to DMA registers.',
    busOwner: 'CPU',
  },
  {
    step: '2. Storage → DMA Request (DREQ)',
    detail: 'Storage buffer signals word ready after 100 device cycles.',
    busOwner: 'Device Buffer',
  },
  {
    step: '3. Bus Grant & Cycle Stealing (DACK)',
    detail: 'DMA controller steals 1 bus cycle per word to transfer straight to RAM.',
    busOwner: 'DMA Controller (Cycle Steal)',
  },
  {
    step: '4. Completion Interrupt',
    detail: 'DMA raises single completion interrupt after entire block reaches RAM.',
    busOwner: 'CPU (ISR Complete)',
  },
]

export function IOInterfacingLabPage() {
  const [config, setConfig] = useState<IOSimulationConfig>(DEFAULT_IO)
  const [persist, setPersist] = useState(false)
  const [result, setResult] = useState<IOComparisonResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [dmaStageIdx, setDmaStageIdx] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)

  useEffect(() => {
    apiClient
      .getDefaults()
      .then((defaults) => {
        if (defaults.io) setConfig(defaults.io)
      })
      .catch(() => {
        // Keep local fallback aligned with /config/defaults
      })
  }, [])

  useEffect(() => {
    if (!isPlaying) return
    const timer = window.setInterval(() => {
      setDmaStageIdx((prev) => (prev + 1) % DMA_STAGES.length)
    }, 1100)
    return () => window.clearInterval(timer)
  }, [isPlaying])

  const handleCompare = async (e?: FormEvent) => {
    e?.preventDefault()
    setLoading(true)
    setError(null)
    try {
      const res = await apiClient.compareIO({ io: config, persist })
      setResult(res)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'I/O simulation failed')
    } finally {
      setLoading(false)
    }
  }

  const pio = result?.methods.find((m) => m.mode === 'programmed_io')
  const intr = result?.methods.find((m) => m.mode === 'interrupt_driven')
  const dmaCs = result?.methods.find((m) => m.mode === 'dma_cycle_stealing')

  const methodChartData =
    result?.methods.map((m) => ({
      name: m.label.replace(' (Polling)', '').replace(' (Cycle Stealing)', ' CS').replace(' (Burst Mode)', ' Burst'),
      cpuBusy: m.cpu_busy_cycles,
      usefulCpu: m.useful_cpu_cycles_available,
      busContention: m.bus_contention_cycles,
    })) ?? []

  const scalingChartData =
    result?.size_scaling.map((s) => ({
      size: s.size_label,
      PIO: s.pio_cpu_busy_cycles,
      Interrupt: s.interrupt_cpu_busy_cycles,
      DMA_CS: s.dma_cycle_steal_cpu_busy_cycles,
    })) ?? []

  const activeStage = DMA_STAGES[dmaStageIdx]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
      <div className="grid-metrics">
        <MetricCard
          label="PIO CPU Busy Cycles"
          value={pio ? pio.cpu_busy_cycles.toLocaleString() : '—'}
          subtitle={pio ? `${pio.cpu_availability_pct}% CPU available` : 'Run I/O comparison'}
          accent="var(--accent-rose)"
        />
        <MetricCard
          label="Interrupt CPU Busy Cycles"
          value={intr ? intr.cpu_busy_cycles.toLocaleString() : '—'}
          subtitle={intr ? `${intr.cpu_availability_pct}% CPU available` : '44c/word ISR overhead'}
          accent="var(--accent-amber)"
        />
        <MetricCard
          label="DMA (Cycle Steal) CPU Busy"
          value={dmaCs ? dmaCs.cpu_busy_cycles.toLocaleString() : '—'}
          subtitle={
            dmaCs
              ? `${dmaCs.bus_contention_cycles.toLocaleString()} bus-steal cycles | Elapsed: ${dmaCs.total_transfer_cycles.toLocaleString()}c`
              : '300c setup + completion'
          }
          accent="var(--accent-emerald)"
        />
        <MetricCard
          label="CPU Cycles Saved (DMA vs PIO)"
          value={dmaCs ? dmaCs.cpu_cycles_saved_vs_pio.toLocaleString() : '—'}
          subtitle={
            dmaCs
              ? `${dmaCs.cpu_availability_pct}% CPU avail (${dmaCs.relative_efficiency_vs_pio}× CPU eff; not faster elapsed time)`
              : 'CPU efficiency vs PIO'
          }
          accent="var(--accent-cyan)"
        />
      </div>

      <div className="grid-two-col">
        <SectionCard
          title="I/O & DMA Timing Configuration"
          subtitle="Defaults match COA report (4 KB block, 4 B word, 100c device, 44c ISR, 300c DMA, 1c steal)"
          action={<StatusBadge tone="info">Module 4 • I/O &amp; DMA</StatusBadge>}
        >
          <form onSubmit={handleCompare} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              {[
                { label: '512 B (Small)', bytes: 512 },
                { label: '4 KB (Default)', bytes: 4096 },
                { label: '16 KB', bytes: 16384 },
                { label: '64 KB (Large)', bytes: 65536 },
                { label: '256 KB', bytes: 262144 },
              ].map((preset) => (
                <button
                  key={preset.bytes}
                  type="button"
                  className={
                    config.transfer_size_bytes === preset.bytes ? 'btn btn-primary' : 'btn btn-secondary'
                  }
                  style={{ padding: '0.34rem 0.7rem', fontSize: '0.76rem' }}
                  onClick={() => setConfig({ ...config, transfer_size_bytes: preset.bytes })}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="io-size">Transfer Size (Bytes)</label>
                <input
                  id="io-size"
                  type="number"
                  min={4}
                  step={4}
                  value={config.transfer_size_bytes}
                  onChange={(e) => setConfig({ ...config, transfer_size_bytes: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="io-word">Word Size (Bytes)</label>
                <input
                  id="io-word"
                  type="number"
                  min={1}
                  max={64}
                  value={config.word_size_bytes}
                  onChange={(e) => setConfig({ ...config, word_size_bytes: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="io-dev">Device Cycles / Word</label>
                <input
                  id="io-dev"
                  type="number"
                  min={1}
                  value={config.device_cycles_per_word}
                  onChange={(e) => setConfig({ ...config, device_cycles_per_word: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="io-isr">ISR Overhead / Word</label>
                <input
                  id="io-isr"
                  type="number"
                  min={1}
                  value={config.isr_overhead_cycles_per_word}
                  onChange={(e) =>
                    setConfig({ ...config, isr_overhead_cycles_per_word: Number(e.target.value) })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="io-dma-setup">DMA Setup + Completion</label>
                <input
                  id="io-dma-setup"
                  type="number"
                  min={10}
                  value={config.dma_setup_completion_cycles}
                  onChange={(e) =>
                    setConfig({ ...config, dma_setup_completion_cycles: Number(e.target.value) })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="io-steal">Cycle Steal / Word</label>
                <input
                  id="io-steal"
                  type="number"
                  min={1}
                  value={config.dma_cycle_steal_cycles_per_word}
                  onChange={(e) =>
                    setConfig({ ...config, dma_cycle_steal_cycles_per_word: Number(e.target.value) })
                  }
                />
              </div>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={persist}
                onChange={(e) => setPersist(e.target.checked)}
              />
              Save I/O comparison to SQLite
            </label>

            {error && <div style={{ color: 'var(--accent-rose)', fontSize: '0.82rem' }}>{error}</div>}

            <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? 'Comparing I/O Modes...' : 'Compare PIO vs Interrupt vs DMA'}
              </button>
              {result?.experiment_id && (
                <StatusBadge tone="ok">Saved: {result.experiment_id.slice(0, 8)}</StatusBadge>
              )}
            </div>
          </form>
        </SectionCard>

        <SectionCard
          title="Animated DMA Transfer Bus Flow"
          subtitle={`${activeStage.step} • Bus Owner: ${activeStage.busOwner}`}
          action={
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '0.32rem 0.6rem' }}
                onClick={() => setIsPlaying((p) => !p)}
                aria-label="Play or pause DMA diagram"
              >
                {isPlaying ? <Pause size={14} /> : <Play size={14} />}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '0.32rem 0.6rem' }}
                onClick={() => setDmaStageIdx((i) => (i + 1) % DMA_STAGES.length)}
                aria-label="Next DMA stage"
              >
                <SkipForward size={14} />
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '0.32rem 0.6rem' }}
                onClick={() => {
                  setIsPlaying(false)
                  setDmaStageIdx(0)
                }}
                aria-label="Reset DMA stage"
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
              gap: '0.65rem',
              flexWrap: 'wrap',
              marginBottom: '0.9rem',
            }}
          >
            <div
              style={{
                flex: '1 1 120px',
                padding: '0.8rem',
                borderRadius: 'var(--radius-md)',
                border: `1px solid ${dmaStageIdx === 1 ? 'var(--accent-amber)' : 'var(--border-strong)'}`,
                background: dmaStageIdx === 1 ? 'rgba(251, 191, 36, 0.14)' : 'var(--bg-surface-alt)',
                textAlign: 'center',
              }}
            >
              <HardDrive size={18} style={{ color: 'var(--accent-amber)', marginBottom: 4 }} />
              <div style={{ fontSize: '0.78rem', fontWeight: 600 }}>PNR Storage</div>
              <div className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                {config.device_cycles_per_word}c / word
              </div>
            </div>

            <ArrowRight size={16} color="#94a3b8" />

            <div
              style={{
                flex: '1 1 140px',
                padding: '0.8rem',
                borderRadius: 'var(--radius-md)',
                border: `1px solid ${dmaStageIdx === 2 ? 'var(--accent-cyan)' : 'var(--border-strong)'}`,
                background: dmaStageIdx === 2 ? 'rgba(34, 211, 238, 0.16)' : 'var(--bg-surface-alt)',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--accent-cyan)' }}>
                DMA Controller
              </div>
              <div className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                {dmaStageIdx === 2 ? 'CYCLE STEAL (1c)' : `Setup ${config.dma_setup_completion_cycles}c`}
              </div>
            </div>

            <ArrowRight size={16} color="#94a3b8" />

            <div
              style={{
                flex: '1 1 120px',
                padding: '0.8rem',
                borderRadius: 'var(--radius-md)',
                border: `1px solid ${dmaStageIdx === 0 || dmaStageIdx === 3 ? 'var(--accent-emerald)' : 'var(--border-strong)'}`,
                background:
                  dmaStageIdx === 0 || dmaStageIdx === 3
                    ? 'rgba(52, 211, 153, 0.15)'
                    : 'var(--bg-surface-alt)',
                textAlign: 'center',
              }}
            >
              <Cpu size={18} style={{ color: 'var(--accent-emerald)', marginBottom: 4 }} />
              <div style={{ fontSize: '0.78rem', fontWeight: 600 }}>CPU &amp; Main RAM</div>
              <div className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                {dmaStageIdx === 2 ? 'Runs concurrently' : 'Init / Complete'}
              </div>
            </div>
          </div>

          <div
            style={{
              padding: '0.75rem 0.9rem',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-surface-alt)',
              fontSize: '0.8rem',
              color: 'var(--text-secondary)',
            }}
          >
            {activeStage.detail}
          </div>

          {result && (
            <div
              style={{
                marginTop: '0.85rem',
                padding: '0.75rem 0.9rem',
                borderRadius: 'var(--radius-sm)',
                background: 'rgba(52, 211, 153, 0.1)',
                border: '1px solid rgba(52, 211, 153, 0.35)',
                fontSize: '0.8rem',
              }}
            >
              <strong>CPU Efficiency Winner (Lowest CPU Busy / Contention):</strong> {result.explanation}
            </div>
          )}
        </SectionCard>
      </div>

      {result && (
        <>
          <div className="grid-two-col">
            <SectionCard
              title="CPU Busy vs Useful CPU Overlap (Selected Transfer)"
              subtitle="CPU execution cost and bus contention are tracked separately"
            >
              <COABarChart
                data={methodChartData}
                xKey="name"
                series={[
                  { dataKey: 'cpuBusy', name: 'CPU Busy Cycles', color: '#FF765E' },
                  { dataKey: 'usefulCpu', name: 'Useful CPU Cycles Available', color: '#25B887' },
                  { dataKey: 'busContention', name: 'Bus Contention (Cycle Steal)', color: '#F5A623' },
                ]}
              />
            </SectionCard>

            <SectionCard
              title="Small vs Large Transfer CPU Overhead Scaling"
              subtitle="Interrupt beats DMA on tiny blocks; DMA dominates larger blocks"
            >
              <COABarChart
                data={scalingChartData}
                xKey="size"
                series={[
                  { dataKey: 'PIO', name: 'Programmed I/O', color: '#FF765E' },
                  { dataKey: 'Interrupt', name: 'Interrupt-Driven', color: '#F5A623' },
                  { dataKey: 'DMA_CS', name: 'DMA Cycle Steal', color: '#3978F6' },
                ]}
              />
            </SectionCard>
          </div>

          <SectionCard
            title="Detailed I/O & DMA Comparison Table"
            subtitle={`${config.transfer_size_bytes.toLocaleString()} bytes (${config.transfer_size_bytes / config.word_size_bytes} words) • Winner ranked by lowest CPU busy, then bus contention, then elapsed cycles`}
          >
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Method</th>
                    <th>Elapsed Cycles</th>
                    <th>CPU Busy Cycles</th>
                    <th>Interrupt Overhead</th>
                    <th>DMA Setup/Done</th>
                    <th>Bus Contention</th>
                    <th>CPU Availability</th>
                    <th>Cycles Saved vs PIO</th>
                  </tr>
                </thead>
                <tbody>
                  {result.methods.map((m) => (
                    <tr key={m.mode}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                          <strong>{m.label}</strong>
                          {m.mode === result.best_cpu_efficiency_mode && (
                            <StatusBadge tone="ok">Best CPU Efficiency</StatusBadge>
                          )}
                        </div>
                      </td>
                      <td className="mono">{m.total_transfer_cycles.toLocaleString()}</td>
                      <td className="mono">{m.cpu_busy_cycles.toLocaleString()}</td>
                      <td className="mono">{m.interrupt_overhead_cycles.toLocaleString()}</td>
                      <td className="mono">{m.dma_overhead_cycles.toLocaleString()}</td>
                      <td className="mono">{m.bus_contention_cycles.toLocaleString()}</td>
                      <td>
                        <StatusBadge
                          tone={
                            m.cpu_availability_pct >= 90
                              ? 'ok'
                              : m.cpu_availability_pct > 0
                                ? 'info'
                                : 'error'
                          }
                        >
                          {m.cpu_availability_pct.toFixed(2)}%
                        </StatusBadge>
                      </td>
                      <td className="mono">{m.cpu_cycles_saved_vs_pio.toLocaleString()}</td>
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
