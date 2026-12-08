import { useEffect, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'motion/react'
import { Gauge, MapPin, Pause, Play, RotateCw, Sparkles } from 'lucide-react'

const SPEED_OPTIONS = [
  { label: '0.5×', value: 0.5 },
  { label: '1×', value: 1 },
  { label: '1.5×', value: 1.5 },
  { label: '2.5×', value: 2.5 },
] as const

interface SpokedWheelProps {
  cx: number
  cy: number
  r?: number
  paused: boolean
  wheelDurationSec: number
}

function SpokedWheel({ cx, cy, r = 11.5, paused, wheelDurationSec }: SpokedWheelProps) {
  const spokes = [0, 45, 90, 135]
  return (
    <g>
      <circle cx={cx} cy={cy} r={r + 1.5} fill="#0b1322" />
      <g
        className={`train-anim-wheel ${paused ? 'train-paused' : ''}`}
        style={{ '--wheel-dur': `${wheelDurationSec}s` } as CSSProperties}
      >
        <circle cx={cx} cy={cy} r={r} fill="#1E293B" stroke="#94A3B8" strokeWidth="2.2" />
        <circle cx={cx} cy={cy} r={r - 3.5} fill="none" stroke="#475569" strokeWidth="1" />
        {spokes.map((angle) => {
          const rad = (angle * Math.PI) / 180
          const dx = Math.cos(rad) * (r - 2.2)
          const dy = Math.sin(rad) * (r - 2.2)
          return (
            <line
              key={angle}
              x1={cx - dx}
              y1={cy - dy}
              x2={cx + dx}
              y2={cy + dy}
              stroke="#CBD5E1"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          )
        })}
        <circle cx={cx} cy={cy} r={2.8} fill="#F5A623" />
      </g>
    </g>
  )
}

interface BogieSetProps {
  x: number
  y: number
  paused: boolean
  wheelDurationSec: number
}

function BogieSet({ x, y, paused, wheelDurationSec }: BogieSetProps) {
  return (
    <g>
      <rect x={x - 6} y={y - 9} width={54} height={9} rx={3} fill="#0F172A" stroke="#334155" strokeWidth="1" />
      <rect x={x + 6} y={y - 12} width={30} height={4} rx={1.5} fill="#475569" />
      <SpokedWheel cx={x + 7} cy={y} paused={paused} wheelDurationSec={wheelDurationSec} />
      <SpokedWheel cx={x + 35} cy={y} paused={paused} wheelDurationSec={wheelDurationSec} />
    </g>
  )
}

interface CoachProps {
  x: number
  y: number
  coachLabel: string
  coachColor?: string
  accentStripe?: string
  paused: boolean
  wheelDurationSec: number
}

function PassengerCoach({
  x,
  y,
  coachLabel,
  coachColor = '#1E3A8A',
  accentStripe = '#F5A623',
  paused,
  wheelDurationSec,
}: CoachProps) {
  const windowOffsets = [22, 46, 70, 94, 118, 142, 166]
  return (
    <g>
      {/* Roof AC pods & curve */}
      <rect x={x + 4} y={y - 5} width={196} height={6} rx={3} fill="#334155" />
      <rect x={x + 38} y={y - 8} width={32} height={4} rx={2} fill="#64748B" />
      <rect x={x + 132} y={y - 8} width={32} height={4} rx={2} fill="#64748B" />

      {/* Coach main shell */}
      <rect
        x={x}
        y={y}
        width={204}
        height={60}
        rx={5}
        fill={coachColor}
        stroke="#93C5FD"
        strokeWidth="0.9"
        strokeOpacity="0.45"
      />
      {/* Upper metallic roof trim & lower saffron livery stripe */}
      <rect x={x} y={y} width={204} height={9} rx={4} fill="#1E293B" />
      <rect x={x} y={y + 39} width={204} height={5.5} fill={accentStripe} />
      <rect x={x} y={y + 44.5} width={204} height={2.5} fill="#12B8A6" />
      <rect x={x + 4} y={y + 52} width={196} height={8} rx={2} fill="#0F172A" />

      {/* Coach doors */}
      <rect x={x + 6} y={y + 13} width={11} height={36} rx={1.5} fill="#172554" stroke="#60A5FA" strokeOpacity="0.45" />
      <rect x={x + 187} y={y + 13} width={11} height={36} rx={1.5} fill="#172554" stroke="#60A5FA" strokeOpacity="0.45" />

      {/* Illuminated passenger windows */}
      {windowOffsets.map((wx) => (
        <g key={wx}>
          <rect
            x={x + wx}
            y={y + 15}
            width={18}
            height={17}
            rx={2.5}
            fill="#FDE68A"
            stroke="#0F172A"
            strokeWidth="1.2"
          />
          <rect x={x + wx + 2} y={y + 17} width={14} height={5} rx={1} fill="#FEF3C7" opacity="0.6" />
        </g>
      ))}

      {/* Coach identifier badge */}
      <rect x={x + 88} y={y + 47} width={28} height={9} rx={2} fill="#15243A" />
      <text
        x={x + 102}
        y={y + 53.5}
        textAnchor="middle"
        fill="#E2E8F0"
        fontSize="6.5"
        fontFamily="monospace"
        fontWeight="700"
      >
        {coachLabel}
      </text>

      {/* Wheel bogies */}
      <BogieSet x={x + 24} y={y + 66} paused={paused} wheelDurationSec={wheelDurationSec} />
      <BogieSet x={x + 138} y={y + 66} paused={paused} wheelDurationSec={wheelDurationSec} />
    </g>
  )
}

interface CinematicTrainHeroProps {
  totalExperiments: number | null
  avgL1HitRatio: number | null
  avgSpeedup: number | null
}

export function CinematicTrainHero({
  totalExperiments,
  avgL1HitRatio,
  avgSpeedup,
}: CinematicTrainHeroProps) {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false)
  const [isPlaying, setIsPlaying] = useState(true)
  const [hasPausedOnce, setHasPausedOnce] = useState(false)
  const [speed, setSpeed] = useState<number>(1)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const syncPreference = () => {
      setPrefersReducedMotion(mq.matches)
      if (mq.matches) {
        setIsPlaying(false)
      }
    }
    syncPreference()
    mq.addEventListener('change', syncPreference)
    return () => mq.removeEventListener('change', syncPreference)
  }, [])

  const effectivelyPaused = !isPlaying || prefersReducedMotion
  const wheelDurationSec = Number((0.78 / speed).toFixed(3))
  const trackDurationSec = Number((0.36 / speed).toFixed(3))
  const polesDurationSec = Number((1.75 / speed).toFixed(3))
  const skyDurationSec = Number((9.5 / speed).toFixed(3))

  const handlePause = () => {
    setIsPlaying(false)
    setHasPausedOnce(true)
  }

  const handlePlayOrResume = () => {
    setIsPlaying(true)
  }

  // Sleeper repeat strip wider than viewBox (2400px in multiples of 24px)
  const sleepers = Array.from({ length: 65 }, (_, i) => i * 24)
  const oheMasts = Array.from({ length: 8 }, (_, i) => i * 240)
  const stars = [
    [70, 26], [140, 42], [210, 18], [295, 36], [380, 22], [465, 44],
    [540, 16], [640, 32], [735, 24], [835, 40], [925, 19], [1020, 35], [1110, 22],
  ]

  return (
    <motion.section
      initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: prefersReducedMotion ? 0 : 0.35 }}
      className="hero-cinematic"
      aria-label="Cinematic Indian passenger train simulation header"
      data-testid="cinematic-train-hero"
    >
      {/* Top Info & Controls Bar inside Dark Railway Navy Canvas */}
      <div
        style={{
          padding: '1.15rem 1.4rem 0.65rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          flexWrap: 'wrap',
          gap: '0.85rem',
        }}
      >
        <div style={{ maxWidth: 680 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                fontSize: '0.72rem',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.07em',
                color: '#7DD3FC',
                background: 'rgba(57, 120, 246, 0.22)',
                border: '1px solid rgba(57, 120, 246, 0.4)',
                padding: '0.2rem 0.6rem',
                borderRadius: '999px',
              }}
            >
              <Sparkles size={12} /> RAILCORE INDIA • COA Command Suite
            </span>
            {prefersReducedMotion && (
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  color: '#FDE68A',
                  background: 'rgba(245, 166, 35, 0.2)',
                  border: '1px solid rgba(245, 166, 35, 0.45)',
                  padding: '0.18rem 0.55rem',
                  borderRadius: '999px',
                }}
              >
                Reduced Motion Active
              </span>
            )}
          </div>
          <h1
            style={{
              fontSize: '1.42rem',
              fontWeight: 800,
              letterSpacing: '-0.02em',
              marginTop: '0.45rem',
              color: '#FFFFFF',
            }}
          >
            Cache-Memory Hierarchy &amp; Interfacing for Indian Rail Ticketing Servers
          </h1>
          <p style={{ fontSize: '0.84rem', color: '#CBD5E1', marginTop: '0.25rem' }}>
            Synthetic Zipf 2,000-train server workload evaluation across private L1/shared L2 cache,
            32-bit TLB virtual memory, IEEE 754 fare arithmetic, DMA interfacing, and multi-core scaling.
          </p>
        </div>

        {/* Train Motion Controls */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '0.45rem',
            background: 'rgba(11, 20, 36, 0.65)',
            border: '1px solid rgba(148, 163, 184, 0.25)',
            borderRadius: '10px',
            padding: '0.4rem 0.55rem',
          }}
        >
          {effectivelyPaused ? (
            <button
              type="button"
              className="btn"
              onClick={handlePlayOrResume}
              disabled={prefersReducedMotion}
              aria-label={hasPausedOnce ? 'Resume train animation' : 'Play train animation'}
              style={{
                padding: '0.35rem 0.72rem',
                fontSize: '0.76rem',
                background: '#25B887',
                color: '#052E20',
                fontWeight: 700,
              }}
            >
              <Play size={13} /> {hasPausedOnce ? 'Resume' : 'Play'}
            </button>
          ) : (
            <button
              type="button"
              className="btn"
              onClick={handlePause}
              aria-label="Pause train animation"
              style={{
                padding: '0.35rem 0.72rem',
                fontSize: '0.76rem',
                background: '#F5A623',
                color: '#2B1700',
                fontWeight: 700,
              }}
            >
              <Pause size={13} /> Pause
            </button>
          )}

          <div
            role="group"
            aria-label="Train animation speed"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
          >
            <Gauge size={13} color="#94A3B8" style={{ marginLeft: 4, marginRight: 2 }} />
            {SPEED_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setSpeed(opt.value)}
                aria-pressed={speed === opt.value}
                style={{
                  padding: '0.25rem 0.48rem',
                  borderRadius: '6px',
                  border:
                    speed === opt.value
                      ? '1px solid #3978F6'
                      : '1px solid rgba(148, 163, 184, 0.22)',
                  background: speed === opt.value ? 'rgba(57, 120, 246, 0.32)' : 'transparent',
                  color: speed === opt.value ? '#FFFFFF' : '#CBD5E1',
                  fontSize: '0.73rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <span
            className="mono"
            style={{
              fontSize: '0.71rem',
              color: effectivelyPaused ? '#FBBF24' : '#34D399',
              paddingLeft: '0.25rem',
            }}
          >
            {effectivelyPaused ? 'PAUSED' : `MOVING ${speed}×`}
          </span>
        </div>
      </div>

      {/* Cinematic SVG Train Stage */}
      <div style={{ width: '100%', overflow: 'hidden', position: 'relative' }}>
        <svg
          viewBox="0 0 1160 225"
          preserveAspectRatio="xMidYMid slice"
          style={{ width: '100%', height: 'auto', minHeight: 170, maxHeight: 235, display: 'block' }}
          role="img"
          aria-label="Animated Indian passenger express train with locomotive, four connected coaches, spoked wheels, overhead catenary, and railway tracks"
        >
          <defs>
            <linearGradient id="skyTwilight" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0D182B" />
              <stop offset="68%" stopColor="#172A46" />
              <stop offset="100%" stopColor="#2A396B" />
            </linearGradient>
            <linearGradient id="duskGlow" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(245, 166, 35, 0)" />
              <stop offset="100%" stopColor="rgba(245, 166, 35, 0.16)" />
            </linearGradient>
            <linearGradient id="headlightCone" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="rgba(254, 240, 138, 0.72)" />
              <stop offset="55%" stopColor="rgba(253, 224, 71, 0.22)" />
              <stop offset="100%" stopColor="rgba(253, 224, 71, 0)" />
            </linearGradient>
            <linearGradient id="locoBody" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#1E3A8A" />
              <stop offset="65%" stopColor="#2563EB" />
              <stop offset="100%" stopColor="#1D4ED8" />
            </linearGradient>
          </defs>

          {/* Sky & Twilight Horizon */}
          <rect width="1160" height="190" fill="url(#skyTwilight)" />
          <rect y="110" width="1160" height="80" fill="url(#duskGlow)" />

          {/* Distant Stars */}
          {stars.map(([sx, sy], idx) => (
            <circle key={idx} cx={sx} cy={sy} r={idx % 3 === 0 ? 1.5 : 1} fill="#E2E8F0" opacity="0.7" />
          ))}

          {/* Parallax Distant Viaduct & Skyline Layer */}
          <g
            className={`train-anim-skyline ${effectivelyPaused ? 'train-paused' : ''}`}
            style={{ '--sky-dur': `${skyDurationSec}s` } as CSSProperties}
            opacity="0.32"
          >
            {Array.from({ length: 4 }, (_, block) => {
              const bx = block * 420
              return (
                <g key={block} transform={`translate(${bx}, 0)`}>
                  <path
                    d="M0 175 L0 142 L45 142 L55 124 L110 124 L120 146 L195 146 L210 118 L270 118 L285 150 L360 150 L375 130 L420 130 L420 175 Z"
                    fill="#0F172A"
                  />
                  {/* Bridge arches silhouette */}
                  <rect x="0" y="160" width="420" height="15" fill="#1E293B" />
                </g>
              )
            })}
          </g>

          {/* 25 kV Overhead Catenary Wire */}
          <line x1="0" y1="62" x2="1160" y2="62" stroke="#64748B" strokeWidth="1.2" opacity="0.65" />
          <line x1="0" y1="53" x2="1160" y2="53" stroke="#475569" strokeWidth="0.9" opacity="0.55" />

          {/* Moving OHE Catenary Masts */}
          <g
            className={`train-anim-poles ${effectivelyPaused ? 'train-paused' : ''}`}
            style={{ '--poles-dur': `${polesDurationSec}s` } as CSSProperties}
          >
            {oheMasts.map((mx) => (
              <g key={mx}>
                <rect x={mx} y="44" width="4.5" height="145" fill="#334155" />
                <line x1={mx + 2} y1="53" x2={mx + 24} y2="62" stroke="#64748B" strokeWidth="1.4" />
                <line x1={mx + 2} y1="62" x2={mx + 26} y2="62" stroke="#94A3B8" strokeWidth="1.8" />
              </g>
            ))}
          </g>

          {/* CONNECTED PASSENGER TRAIN CONSIST (Moving Forward Right →) */}
          <g className={effectivelyPaused ? '' : 'train-anim-body'}>
            {/* 4 Connected Coaches with Flexible Vestibule Bellows */}
            <PassengerCoach
              x={30}
              y={105}
              coachLabel="LHB-SL"
              coachColor="#1E3A8A"
              paused={effectivelyPaused}
              wheelDurationSec={wheelDurationSec}
            />
            {/* Vestibule Connector 1 */}
            <rect x={233} y={114} width={9} height={42} rx={1.5} fill="#0B1322" stroke="#475569" strokeWidth="1" />
            <line x1={236} y1={116} x2={236} y2={154} stroke="#334155" strokeWidth="1" />

            <PassengerCoach
              x={241}
              y={105}
              coachLabel="3A-B2"
              coachColor="#1E40AF"
              paused={effectivelyPaused}
              wheelDurationSec={wheelDurationSec}
            />
            {/* Vestibule Connector 2 */}
            <rect x={444} y={114} width={9} height={42} rx={1.5} fill="#0B1322" stroke="#475569" strokeWidth="1" />
            <line x1={447} y1={116} x2={447} y2={154} stroke="#334155" strokeWidth="1" />

            <PassengerCoach
              x={452}
              y={105}
              coachLabel="2A-A1"
              coachColor="#1D4ED8"
              paused={effectivelyPaused}
              wheelDurationSec={wheelDurationSec}
            />
            {/* Vestibule Connector 3 */}
            <rect x={655} y={114} width={9} height={42} rx={1.5} fill="#0B1322" stroke="#475569" strokeWidth="1" />
            <line x1={658} y1={116} x2={658} y2={154} stroke="#334155" strokeWidth="1" />

            <PassengerCoach
              x={663}
              y={105}
              coachLabel="1A-H1"
              coachColor="#2563EB"
              accentStripe="#12B8A6"
              paused={effectivelyPaused}
              wheelDurationSec={wheelDurationSec}
            />

            {/* Locomotive-to-Coach Coupler */}
            <rect x={866} y={146} width={14} height={6} rx={2} fill="#64748B" />
            <rect x={867} y={118} width={10} height={34} rx={1} fill="#0F172A" opacity="0.85" />

            {/* WAP-7 / Vande-Inspired Indian Electric Locomotive */}
            <g>
              {/* Raised Roof Pantograph reaching overhead catenary y=62 */}
              <path
                d="M908 98 L924 78 L908 64 M938 98 L924 78 L938 64"
                fill="none"
                stroke="#CBD5E1"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <line x1="900" y1="63" x2="946" y2="63" stroke="#F5A623" strokeWidth="2.6" strokeLinecap="round" />

              {/* Main aerodynamic nose & loco body */}
              <path
                d="M876 164 L876 101 Q876 96 882 96 L995 96 Q1022 96 1044 126 L1056 146 Q1059 156 1049 164 Z"
                fill="url(#locoBody)"
                stroke="#93C5FD"
                strokeWidth="1.2"
                strokeOpacity="0.65"
              />
              {/* Saffron & Teal Livery Band */}
              <path
                d="M876 138 L1049 138 L1054 146 L876 146 Z"
                fill="#F5A623"
              />
              <rect x="876" y="146" width="177" height="4" fill="#12B8A6" />

              {/* Locomotive Cab Windshield & Side Window */}
              <path
                d="M982 103 L1009 103 Q1024 108 1032 126 L982 126 Z"
                fill="#E0F2FE"
                stroke="#0F172A"
                strokeWidth="1.6"
              />
              <rect x="952" y="106" width="22" height="18" rx={2} fill="#BAE6FD" stroke="#0F172A" strokeWidth="1.2" />

              {/* Equipment grilles & number plate */}
              {[892, 906, 920, 934].map((gx) => (
                <rect key={gx} x={gx} y="108" width="9" height="22" rx={1} fill="#0F172A" opacity="0.55" />
              ))}
              <rect x="960" y="139" width="54" height="10" rx={2} fill="#15243A" />
              <text
                x="987"
                y="146"
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize="6.5"
                fontFamily="monospace"
                fontWeight="700"
              >
                WAP-7 30284
              </text>

              {/* Underframe Skirt & Cowcatcher */}
              <rect x="880" y="156" width="166" height="9" rx={2} fill="#0F172A" />
              <path d="M1044 156 L1064 170 L1038 170 Z" fill="#F5A623" stroke="#0F172A" strokeWidth="1" />

              {/* Headlight Lamp + Volumetric Beam */}
              <circle cx="1050" cy="133" r="4.5" fill="#FEF08A" />
              <circle cx="1008" cy="100" r="3" fill="#FDE047" />
              <polygon
                points="1052,131 1160,108 1160,178 1052,137"
                fill="url(#headlightCone)"
                opacity={effectivelyPaused ? 0.5 : 0.95}
              />

              {/* Heavy Co-Co Bogie Wheel Sets (3+3 Spoked Wheels) */}
              <SpokedWheel cx={902} cy={171} r={12} paused={effectivelyPaused} wheelDurationSec={wheelDurationSec} />
              <SpokedWheel cx={928} cy={171} r={12} paused={effectivelyPaused} wheelDurationSec={wheelDurationSec} />
              <SpokedWheel cx={954} cy={171} r={12} paused={effectivelyPaused} wheelDurationSec={wheelDurationSec} />
              <SpokedWheel cx={994} cy={171} r={12} paused={effectivelyPaused} wheelDurationSec={wheelDurationSec} />
              <SpokedWheel cx={1020} cy={171} r={12} paused={effectivelyPaused} wheelDurationSec={wheelDurationSec} />
            </g>
          </g>

          {/* Railway Ballast Embankment & Steel Rails */}
          <rect x="0" y="183" width="1160" height="42" fill="#0B1322" />
          <line x1="0" y1="183.5" x2="1160" y2="183.5" stroke="#CBD5E1" strokeWidth="2.8" />
          <line x1="0" y1="186" x2="1160" y2="186" stroke="#64748B" strokeWidth="1.5" />

          {/* Animated Concrete Sleepers */}
          <g
            className={`train-anim-sleepers ${effectivelyPaused ? 'train-paused' : ''}`}
            style={{ '--track-dur': `${trackDurationSec}s` } as CSSProperties}
          >
            {sleepers.map((sx) => (
              <rect key={sx} x={sx} y="187" width="11" height="8" rx={1.5} fill="#475569" />
            ))}
          </g>
        </svg>
      </div>

      {/* Bottom Live Telemetry & Navigation Bar */}
      <div
        style={{
          padding: '0.7rem 1.4rem',
          background: 'rgba(11, 20, 36, 0.55)',
          borderTop: '1px solid rgba(148, 163, 184, 0.18)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.8rem',
          fontSize: '0.78rem',
        }}
      >
        <div style={{ display: 'flex', gap: '1.2rem', flexWrap: 'wrap', alignItems: 'center', color: '#E2E8F0' }}>
          <span>
            <RotateCw size={12} style={{ verticalAlign: 'middle', marginRight: 5, color: '#3978F6' }} />
            SQLite Runs:{' '}
            <strong className="mono" style={{ color: '#FFFFFF' }}>
              {totalExperiments !== null ? totalExperiments : '—'}
            </strong>
          </span>
          <span>
            Avg L1 Hit:{' '}
            <strong className="mono" style={{ color: '#25B887' }}>
              {avgL1HitRatio !== null ? `${(avgL1HitRatio * 100).toFixed(2)}%` : '—'}
            </strong>
          </span>
          <span>
            Avg Parallel Speedup:{' '}
            <strong className="mono" style={{ color: '#7DD3FC' }}>
              {avgSpeedup !== null ? `${avgSpeedup.toFixed(2)}×` : '—'}
            </strong>
          </span>
        </div>

        <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
          <Link
            to="/network"
            className="btn"
            style={{
              padding: '0.32rem 0.72rem',
              fontSize: '0.76rem',
              background: 'rgba(57, 120, 246, 0.22)',
              borderColor: 'rgba(57, 120, 246, 0.45)',
              color: '#E0F2FE',
            }}
          >
            <MapPin size={13} /> Open 20-Hub India Map
          </Link>
          <Link
            to="/analytics"
            className="btn"
            style={{
              padding: '0.32rem 0.72rem',
              fontSize: '0.76rem',
              background: 'rgba(18, 184, 166, 0.2)',
              borderColor: 'rgba(18, 184, 166, 0.45)',
              color: '#CCFBF1',
            }}
          >
            Run 6-Module Suite
          </Link>
        </div>
      </div>
    </motion.section>
  )
}
