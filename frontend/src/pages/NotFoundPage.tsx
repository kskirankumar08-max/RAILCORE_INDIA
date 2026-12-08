import { Link } from 'react-router-dom'
import { ArrowLeft, Compass } from 'lucide-react'
import { SectionCard } from '../components/common/SectionCard'

export function NotFoundPage() {
  return (
    <SectionCard
      title="404 — Simulation Route Not Found"
      subtitle="The requested URL does not match any RAILCORE INDIA view"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', alignItems: 'flex-start' }}>
        <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
          Check the sidebar or jump directly back to the Overview Command Dashboard or the 20-hub India
          Railway Network map.
        </p>
        <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
          <Link to="/" className="btn btn-primary">
            <ArrowLeft size={14} /> Overview Dashboard
          </Link>
          <Link to="/network" className="btn btn-secondary">
            <Compass size={14} /> India Railway Network
          </Link>
        </div>
      </div>
    </SectionCard>
  )
}
