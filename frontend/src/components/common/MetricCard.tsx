interface MetricCardProps {
  label: string
  value: string | number
  subtitle?: string
  accent?: string
}

export function MetricCard({
  label,
  value,
  subtitle,
  accent = 'var(--accent-blue)',
}: MetricCardProps) {
  return (
    <div
      className="card"
      style={{
        borderTop: `3px solid ${accent}`,
        display: 'flex',
        flexDirection: 'column',
        gap: '0.32rem',
        padding: '1rem 1.1rem',
      }}
    >
      <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
        {label}
      </span>
      <span
        className="mono"
        style={{
          fontSize: '1.42rem',
          fontWeight: 700,
          color: 'var(--navy-primary)',
          letterSpacing: '-0.02em',
        }}
      >
        {value}
      </span>
      {subtitle && (
        <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>{subtitle}</span>
      )}
    </div>
  )
}
