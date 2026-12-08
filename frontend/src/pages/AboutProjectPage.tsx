import { Link } from 'react-router-dom'
import { APP_ROUTES } from '../routes/routeConfig'
import { SectionCard } from '../components/common/SectionCard'
import { StatusBadge } from '../components/common/StatusBadge'

export function AboutProjectPage() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
      <SectionCard
        title="About RAILCORE INDIA"
        subtitle="Simulation and Evaluation of Cache-Memory Hierarchy and Interfacing for Indian Rail Ticketing Servers"
        action={<StatusBadge tone="info">COA Engineering Platform</StatusBadge>}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
          <p>
            <strong style={{ color: 'var(--navy-primary)' }}>RAILCORE INDIA</strong> models how high-concurrency
            railway reservation traffic (seat-map queries, PNR lookups, ticket bookings, fare table evaluations,
            and refunds across 2,000 virtual train services) behaves inside modern server computer architecture.
          </p>
          <div className="callout-disclaimer" role="note">
            Illustrative railway network — simulated routes, not live railway operations. Fare rates and server
            timings are pedagogical COA simulation parameters, not official Indian Railways or IRCTC data.
          </div>
        </div>
      </SectionCard>

      <div className="grid-equal-two">
        <SectionCard
          title="Simulation Architecture & Tech Stack"
          subtitle="Genuine Python simulators backed by SQLite & React"
        >
          <div className="table-wrap">
            <table>
              <tbody>
                <tr>
                  <td><strong>Simulation Engine</strong></td>
                  <td>Python 3.14, FastAPI, Pydantic v2, native <code>sqlite3</code> (WAL mode)</td>
                </tr>
                <tr>
                  <td><strong>Web Frontend</strong></td>
                  <td>React 19, TypeScript, Vite 8, React Router, Motion, Recharts, Lucide Icons</td>
                </tr>
                <tr>
                  <td><strong>Deterministic Hashing</strong></td>
                  <td>Seeded PRNG + full-trace SHA-256 binary op hashing across 200k+ accesses</td>
                </tr>
                <tr>
                  <td><strong>Memory Subsystems</strong></td>
                  <td>L1/L2 cache (Direct, N-Way, Fully-Assoc; FIFO/LRU/Random; WT/WB) + 32-bit VA → PA TLB</td>
                </tr>
                <tr>
                  <td><strong>Arithmetic &amp; I/O</strong></td>
                  <td>IEEE 754 binary32 quantization vs Decimal + PIO / Interrupt / DMA Cycle-Steal / Burst</td>
                </tr>
                <tr>
                  <td><strong>Multi-Core Model</strong></td>
                  <td>Private L1s with snoop dirty write-back invalidation + round-robin shared L2 + Amdahl</td>
                </tr>
              </tbody>
            </table>
          </div>
        </SectionCard>

        <SectionCard
          title="Key COA Evaluation Formulas"
          subtitle="Implemented in backend simulators without UI guesswork"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', fontSize: '0.8rem' }}>
            <div style={{ padding: '0.6rem', background: 'var(--bg-surface-alt)', borderRadius: 'var(--radius-sm)' }}>
              <strong>AMAT:</strong>{' '}
              <span className="mono">AMAT = T_L1 + MR_L1 × (T_L2 + MR_L2,local × T_RAM)</span>
            </div>
            <div style={{ padding: '0.6rem', background: 'var(--bg-surface-alt)', borderRadius: 'var(--radius-sm)' }}>
              <strong>EMAT:</strong>{' '}
              <span className="mono">EMAT = HR_TLB × T_TLB + (1 − HR_TLB) × (T_walk + PF_rate × T_disk)</span>
            </div>
            <div style={{ padding: '0.6rem', background: 'var(--bg-surface-alt)', borderRadius: 'var(--radius-sm)' }}>
              <strong>IEEE 754 Binary32:</strong>{' '}
              <span className="mono">(-1)^s × 2^(E − 127) × (1 + fraction)</span>
            </div>
            <div style={{ padding: '0.6rem', background: 'var(--bg-surface-alt)', borderRadius: 'var(--radius-sm)' }}>
              <strong>Amdahl&apos;s Law:</strong>{' '}
              <span className="mono">Speedup(N) = 1 / ((1 − P) + P / N)</span>, default{' '}
              <span className="mono">1 − P = 0.10</span>
            </div>
          </div>
        </SectionCard>
      </div>

      <SectionCard
        title="Reconciled Application Route Inventory (11 Routes)"
        subtitle="Each required master specification area maps to a dedicated, non-duplicate React Router destination"
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Route Path</th>
                <th>Destination Name</th>
                <th>Category</th>
                <th>Purpose</th>
              </tr>
            </thead>
            <tbody>
              {APP_ROUTES.map((route, idx) => (
                <tr key={route.path}>
                  <td className="mono">{idx + 1}</td>
                  <td className="mono">
                    <Link to={route.path} style={{ color: 'var(--ink-blue)', fontWeight: 600 }}>
                      {route.path}
                    </Link>
                  </td>
                  <td style={{ fontWeight: 600 }}>{route.label}</td>
                  <td><StatusBadge tone="info">{route.group}</StatusBadge></td>
                  <td style={{ color: 'var(--text-secondary)' }}>{route.subtitle}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  )
}
