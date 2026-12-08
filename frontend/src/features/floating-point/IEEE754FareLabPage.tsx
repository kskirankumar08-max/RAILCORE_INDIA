import { useEffect, useState, type FormEvent } from 'react'
import { apiClient } from '../../api/client'
import { COABarChart } from '../../components/charts/COABarChart'
import { MetricCard } from '../../components/common/MetricCard'
import { SectionCard } from '../../components/common/SectionCard'
import { StatusBadge } from '../../components/common/StatusBadge'
import type {
  ArithmeticCalculateRequest,
  ArithmeticCalculateResult,
  IEEE754Breakdown,
} from '../../types/api'

const DEFAULT_REQ: ArithmeticCalculateRequest = {
  base_fare: '1245.50',
  gst_percent: '5.0',
  tatkal_percent: '30.0',
  cancellation_percent: '25.0',
  batch_bookings: 1000,
  inspect_value: null,
  persist: false,
}

function BitStrip({ title, breakdown }: { title: string; breakdown: IEEE754Breakdown }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
        <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>{title}</span>
        <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
          <StatusBadge tone={breakdown.classification === 'normal' ? 'ok' : 'pending'}>
            {breakdown.classification.toUpperCase()}
          </StatusBadge>
          <span className="mono" style={{ fontSize: '0.8rem', color: 'var(--accent-cyan)' }}>
            {breakdown.hex_repr}
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
        <div
          style={{
            flex: '0 0 64px',
            padding: '0.55rem',
            borderRadius: 'var(--radius-sm)',
            background: 'rgba(255, 118, 94, 0.14)',
            border: '1px solid rgba(255, 118, 94, 0.45)',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: '0.68rem', color: 'var(--ink-coral)', fontWeight: 700 }}>
            SIGN (1b)
          </div>
          <div className="mono" style={{ fontSize: '0.9rem', fontWeight: 700 }}>
            {breakdown.sign_bit}
          </div>
        </div>

        <div
          style={{
            flex: '1 1 130px',
            padding: '0.55rem',
            borderRadius: 'var(--radius-sm)',
            background: 'rgba(48, 60, 128, 0.1)',
            border: '1px solid rgba(48, 60, 128, 0.35)',
          }}
        >
          <div style={{ fontSize: '0.68rem', color: 'var(--navy-secondary)', fontWeight: 700 }}>
            EXPONENT (8b • biased {breakdown.exponent_biased} / unbiased {breakdown.exponent_unbiased})
          </div>
          <div className="mono" style={{ fontSize: '0.84rem', letterSpacing: '0.06em' }}>
            {breakdown.exponent_bits}
          </div>
        </div>

        <div
          style={{
            flex: '2 1 240px',
            padding: '0.55rem',
            borderRadius: 'var(--radius-sm)',
            background: 'rgba(57, 120, 246, 0.12)',
            border: '1px solid rgba(57, 120, 246, 0.38)',
          }}
        >
          <div style={{ fontSize: '0.68rem', color: 'var(--ink-blue)', fontWeight: 700 }}>
            FRACTION / MANTISSA (23b)
          </div>
          <div className="mono" style={{ fontSize: '0.84rem', wordBreak: 'break-all' }}>
            {breakdown.mantissa_bits}
          </div>
        </div>
      </div>

      <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
        Exact: {breakdown.value_decimal} • binary32: {breakdown.float32_repr} • bits: {breakdown.binary_32bit.replace(/ /g, '')}
      </div>
    </div>
  )
}

export function IEEE754FareLabPage() {
  const [form, setForm] = useState<ArithmeticCalculateRequest>(DEFAULT_REQ)
  const [scalarInput, setScalarInput] = useState<string>('0.1')
  const [scalarBreakdown, setScalarBreakdown] = useState<IEEE754Breakdown | null>(null)
  const [result, setResult] = useState<ArithmeticCalculateResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    apiClient
      .getDefaults()
      .then((defaults) => {
        if (defaults.floating_point) {
          setForm((prev) => ({
            ...prev,
            base_fare: String(defaults.floating_point!.base_fare),
            gst_percent: String(defaults.floating_point!.gst_percent),
            tatkal_percent: String(defaults.floating_point!.tatkal_percent),
            cancellation_percent: String(defaults.floating_point!.cancellation_percent),
            batch_bookings: defaults.floating_point!.batch_bookings,
          }))
        }
      })
      .catch(() => {
        // Keep local fallback matching /config/defaults
      })
  }, [])

  const handleCalculate = async (e?: FormEvent) => {
    e?.preventDefault()
    setLoading(true)
    setError(null)
    try {
      const res = await apiClient.calculateArithmetic({
        ...form,
        base_fare: String(form.base_fare).trim(),
        gst_percent: String(form.gst_percent).trim(),
        tatkal_percent: String(form.tatkal_percent).trim(),
        cancellation_percent: String(form.cancellation_percent).trim(),
      })
      setResult(res)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'IEEE 754 calculation failed')
    } finally {
      setLoading(false)
    }
  }

  const handleInspectScalar = async (val: number) => {
    setError(null)
    try {
      const breakdown = await apiClient.inspectFloat32(val)
      setScalarBreakdown(breakdown)
      setScalarInput(Object.is(val, -0) ? '-0.0' : String(val))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Scalar inspection failed')
    }
  }

  const componentChartData =
    result?.components
      .filter((c) => c.abs_error !== null)
      .map((c) => ({
        name: c.label,
        absError: Number((c.abs_error ?? 0).toExponential(3)),
      })) ?? []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
      <div className="grid-metrics">
        <MetricCard
          label="Total Payable (Exact vs float32)"
          value={
            result
              ? result.total_payable_float32 !== null
                ? `₹${result.total_payable_float32.toFixed(4)}`
                : result.total_payable_repr
              : '—'
          }
          subtitle={result ? `Exact Decimal: ₹${result.total_payable_exact}` : 'Run fare evaluation'}
          accent="var(--accent-cyan)"
        />
        <MetricCard
          label="Refund Value (binary32)"
          value={
            result
              ? result.refund_float32 !== null
                ? `₹${result.refund_float32.toFixed(4)}`
                : result.refund_repr
              : '—'
          }
          subtitle={
            result
              ? `Exact: ₹${result.refund_exact} | Err: ${result.refund_abs_error !== null ? result.refund_abs_error.toExponential(2) : 'Non-finite'}`
              : 'After cancellation'
          }
          accent="var(--accent-emerald)"
        />
        <MetricCard
          label="Single Fare Abs Error"
          value={
            result
              ? result.total_payable_abs_error !== null
                ? result.total_payable_abs_error.toExponential(3)
                : 'Non-finite'
              : '—'
          }
          subtitle="Quantized intermediate ops"
          accent="var(--accent-amber)"
        />
        <MetricCard
          label={`Batch Drift (${form.batch_bookings.toLocaleString()} tx)`}
          value={
            result
              ? result.batch_abs_error !== null
                ? `₹${result.batch_abs_error.toFixed(4)}`
                : result.batch_total_repr
              : '—'
          }
          subtitle={
            result
              ? result.batch_relative_error_pct !== null
                ? `${result.batch_relative_error_pct.toExponential(2)}% rel. error`
                : 'Overflowed binary32'
              : 'Sequential float32 accumulation'
          }
          accent="var(--accent-rose)"
        />
      </div>

      <div className="grid-two-col">
        <SectionCard
          title="Railway Fare & Precision Configuration"
          subtitle="Demonstration fare parameters only — exact decimal strings preserved without float64 pre-truncation"
          action={<StatusBadge tone="info">Module 3 • IEEE 754</StatusBadge>}
        >
          <form onSubmit={handleCalculate} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="fp-base">Base Fare (INR)</label>
                <input
                  id="fp-base"
                  type="text"
                  inputMode="decimal"
                  className="mono"
                  value={String(form.base_fare)}
                  onChange={(e) => setForm({ ...form, base_fare: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="fp-gst">GST (%)</label>
                <input
                  id="fp-gst"
                  type="text"
                  inputMode="decimal"
                  className="mono"
                  value={String(form.gst_percent)}
                  onChange={(e) => setForm({ ...form, gst_percent: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="fp-tatkal">Tatkal Surcharge (%)</label>
                <input
                  id="fp-tatkal"
                  type="text"
                  inputMode="decimal"
                  className="mono"
                  value={String(form.tatkal_percent)}
                  onChange={(e) => setForm({ ...form, tatkal_percent: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="fp-cancel">Cancellation Charge (%)</label>
                <input
                  id="fp-cancel"
                  type="text"
                  inputMode="decimal"
                  className="mono"
                  value={String(form.cancellation_percent)}
                  onChange={(e) => setForm({ ...form, cancellation_percent: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="fp-batch">Batch Accumulation Count</label>
                <input
                  id="fp-batch"
                  type="number"
                  min={1}
                  max={100000}
                  value={form.batch_bookings}
                  onChange={(e) => setForm({ ...form, batch_bookings: Number(e.target.value) })}
                />
              </div>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={Boolean(form.persist)}
                onChange={(e) => setForm({ ...form, persist: e.target.checked })}
              />
              Save experiment to SQLite
            </label>

            {error && <div style={{ color: 'var(--accent-rose)', fontSize: '0.82rem' }}>{error}</div>}

            <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? 'Evaluating...' : 'Evaluate binary32 Fare'}
              </button>
              {result?.experiment_id && (
                <StatusBadge tone="ok">Saved: {result.experiment_id.slice(0, 8)}</StatusBadge>
              )}
            </div>
          </form>

          <div style={{ marginTop: '1.1rem', paddingTop: '1rem', borderTop: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.5rem' }}>
              Quick binary32 Scalar Inspector (Edge Cases &amp; Bit Patterns)
            </div>
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="text"
                className="mono"
                value={scalarInput}
                onChange={(e) => setScalarInput(e.target.value)}
                style={{
                  width: 140,
                  background: 'var(--bg-surface-alt)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border-strong)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '0.4rem 0.6rem',
                  fontSize: '0.82rem',
                }}
              />
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }}
                onClick={() => {
                  const trimmed = scalarInput.trim().toLowerCase()
                  const parsed = trimmed === '-0' || trimmed === '-0.0' ? -0 : Number(scalarInput)
                  void handleInspectScalar(parsed)
                }}
              >
                Inspect
              </button>
              {[1.0, 0.5, 0.1, -0.0, 1e-40, Number.POSITIVE_INFINITY, Number.NaN].map((preset) => {
                const label = Object.is(preset, -0)
                  ? '-0.0'
                  : Number.isNaN(preset)
                    ? 'NaN'
                    : preset === Number.POSITIVE_INFINITY
                      ? '+Inf'
                      : String(preset)
                return (
                  <button
                    key={label}
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: '0.32rem 0.6rem', fontSize: '0.75rem' }}
                    onClick={() => void handleInspectScalar(preset)}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          </div>
        </SectionCard>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
          <SectionCard
            title="32-Bit IEEE 754 Single-Precision Layout"
            subtitle="1 Sign bit | 8 Exponent bits (bias 127) | 23 Mantissa bits"
          >
            {result ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <BitStrip title="Total Payable (binary32)" breakdown={result.total_payable_breakdown} />
                {scalarBreakdown && (
                  <div style={{ paddingTop: '0.8rem', borderTop: '1px solid var(--border-subtle)' }}>
                    <BitStrip title={`Inspected Scalar (${scalarInput})`} breakdown={scalarBreakdown} />
                  </div>
                )}
              </div>
            ) : scalarBreakdown ? (
              <BitStrip title={`Inspected Scalar (${scalarInput})`} breakdown={scalarBreakdown} />
            ) : (
              <div style={{ padding: '2rem 1rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                Click &ldquo;Evaluate binary32 Fare&rdquo; or inspect a scalar preset to view the 32-bit breakdown.
              </div>
            )}
          </SectionCard>

          {result && (
            <SectionCard title="Quantized Arithmetic Sequence & Diagnostics" subtitle={result.demo_disclaimer}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  {result.formula_steps.map((step) => (
                    <li key={step} className="mono">{step}</li>
                  ))}
                </ul>

                {(result.underflow_detected || result.overflow_detected) && (
                  <div
                    style={{
                      padding: '0.65rem 0.8rem',
                      borderRadius: 'var(--radius-sm)',
                      background: 'rgba(251, 191, 36, 0.12)',
                      border: '1px solid rgba(251, 191, 36, 0.35)',
                      fontSize: '0.78rem',
                    }}
                  >
                    <div style={{ fontWeight: 600, marginBottom: '0.25rem' }}>
                      Diagnostics: {result.subnormal_detected ? 'Subnormal underflow' : ''}{' '}
                      {result.underflow_to_zero_detected ? 'Flush-to-zero underflow' : ''}{' '}
                      {result.overflow_detected ? 'Overflow' : ''}
                    </div>
                    {result.underflow_details.map((msg) => (
                      <div key={msg} className="mono">{msg}</div>
                    ))}
                  </div>
                )}
              </div>
            </SectionCard>
          )}
        </div>
      </div>

      {result && (
        <div className="grid-two-col">
          <SectionCard
            title="Binary32 vs Exact Decimal Component Comparison"
            subtitle="Every intermediate multiplication, addition, and subtraction is quantized to binary32"
          >
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Component</th>
                    <th>Exact Decimal</th>
                    <th>binary32</th>
                    <th>Abs Error</th>
                    <th>Hex</th>
                  </tr>
                </thead>
                <tbody>
                  {result.components.map((c) => (
                    <tr key={c.label}>
                      <td>{c.label}</td>
                      <td className="mono">₹{c.exact_decimal}</td>
                      <td className="mono">
                        {c.float32_value !== null ? `₹${c.float32_value.toFixed(6)}` : c.float32_repr}
                      </td>
                      <td className="mono">
                        {c.abs_error !== null ? c.abs_error.toExponential(3) : 'Non-finite'}
                      </td>
                      <td className="mono">{c.breakdown.hex_repr}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>

          <SectionCard
            title="Component Precision Error Magnitude"
            subtitle="Absolute rounding error per fare stage (binary32 vs Decimal)"
          >
            <COABarChart
              data={componentChartData}
              xKey="name"
              series={[{ dataKey: 'absError', name: 'Abs Error (INR)', color: '#F5A623' }]}
            />
          </SectionCard>
        </div>
      )}
    </div>
  )
}
