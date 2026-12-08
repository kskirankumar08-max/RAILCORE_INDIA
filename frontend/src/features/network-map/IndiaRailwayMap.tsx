import { useEffect, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from 'react'
import { LocateFixed, Pause, Play, Search, ZoomIn, ZoomOut } from 'lucide-react'
import type { CorridorEdge, HubNode, HubWorkloadStat, NetworkTopologyResponse } from '../../types/api'
import { StatusBadge } from '../../components/common/StatusBadge'

interface IndiaRailwayMapProps {
  topology: NetworkTopologyResponse | null
  hubStats?: HubWorkloadStat[]
  compact?: boolean
}

const CORRIDOR_GROUPS: Array<{ group: string; color: string }> = [
  { group: 'Northern Trunk', color: '#3978F6' },
  { group: 'Western High-Density', color: '#F5A623' },
  { group: 'Central Diamond', color: '#8B6CEF' },
  { group: 'Eastern & Northeast', color: '#12B8A6' },
  { group: 'East Coast Coromandel', color: '#25B887' },
  { group: 'Southern Peninsula', color: '#FF765E' },
]

// India schematic silhouette matching lon 68..96 -> x 120..640 | lat 36..7.5 -> y 70..660
const INDIA_OUTLINE_PATH =
  'M248 82 L292 94 L328 168 L368 212 L442 252 L495 224 L545 228 L628 202 L612 276 L588 326 L532 292 L505 322 L515 362 L465 398 L416 446 L356 542 L332 616 L298 652 L270 606 L234 504 L204 422 L210 380 L195 394 L148 378 L152 346 L128 320 L166 252 L222 170 L240 132 L236 96 Z'

export function checkNetworkConnectivity(
  hubs: HubNode[],
  corridors: CorridorEdge[],
): { connected: boolean; reachableCount: number; totalCount: number } {
  if (hubs.length === 0) return { connected: false, reachableCount: 0, totalCount: 0 }
  const hubSet = new Set(hubs.map((h) => h.code))
  const adj = new Map<string, string[]>()
  for (const h of hubs) adj.set(h.code, [])
  for (const e of corridors) {
    if (hubSet.has(e.source) && hubSet.has(e.target)) {
      adj.get(e.source)?.push(e.target)
      adj.get(e.target)?.push(e.source)
    }
  }
  const visited = new Set<string>()
  const queue = [hubs[0].code]
  while (queue.length > 0) {
    const cur = queue.shift()!
    if (visited.has(cur)) continue
    visited.add(cur)
    for (const next of adj.get(cur) ?? []) {
      if (!visited.has(next)) queue.push(next)
    }
  }
  return {
    connected: visited.size === hubs.length,
    reachableCount: visited.size,
    totalCount: hubs.length,
  }
}

export function IndiaRailwayMap({
  topology,
  hubStats = [],
  compact = false,
}: IndiaRailwayMapProps) {
  const [selectedHubCode, setSelectedHubCode] = useState<string>('NDLS')
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [activeGroupFilter, setActiveGroupFilter] = useState<string | null>(null)
  const [zoom, setZoom] = useState<number>(1)
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [isDragging, setIsDragging] = useState(false)
  const [animateTrains, setAnimateTrains] = useState(true)
  const [reducedMotion, setReducedMotion] = useState(false)
  const dragOrigin = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => {
      setReducedMotion(mq.matches)
      if (mq.matches) setAnimateTrains(false)
    }
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  const statsByCode = useMemo(() => {
    const map = new Map<string, HubWorkloadStat>()
    for (const s of hubStats) map.set(s.hub_code, s)
    return map
  }, [hubStats])

  const maxBookings = useMemo(() => {
    if (hubStats.length === 0) return 0
    return Math.max(...hubStats.map((s) => s.booking_count))
  }, [hubStats])

  const connectivity = useMemo(() => {
    if (!topology) return { connected: false, reachableCount: 0, totalCount: 0 }
    return checkNetworkConnectivity(topology.hubs, topology.corridors)
  }, [topology])

  const matchingHubs = useMemo(() => {
    if (!topology) return []
    const q = searchQuery.trim().toLowerCase()
    if (!q) return topology.hubs
    return topology.hubs.filter(
      (h) =>
        h.code.toLowerCase().includes(q) ||
        h.city.toLowerCase().includes(q) ||
        h.name.toLowerCase().includes(q) ||
        h.zone.toLowerCase().includes(q),
    )
  }, [topology, searchQuery])

  const matchingCodes = useMemo(() => new Set(matchingHubs.map((h) => h.code)), [matchingHubs])
  const selectedHub = topology?.hubs.find((h) => h.code === selectedHubCode) ?? null
  const selectedStat = statsByCode.get(selectedHubCode) ?? null

  const connectedCorridorsForSelected = useMemo(() => {
    if (!topology || !selectedHub) return []
    return topology.corridors.filter(
      (c) => c.source === selectedHub.code || c.target === selectedHub.code,
    )
  }, [topology, selectedHub])

  const clampZoom = (z: number) => Math.max(0.85, Math.min(3.0, Number(z.toFixed(2))))

  const handleZoomIn = () => setZoom((z) => clampZoom(z + 0.35))
  const handleZoomOut = () => setZoom((z) => clampZoom(z - 0.35))
  const handleResetView = () => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  const handleWheel = (e: WheelEvent<SVGSVGElement>) => {
    e.preventDefault()
    const delta = e.deltaY < 0 ? 0.2 : -0.2
    setZoom((z) => clampZoom(z + delta))
  }

  const handlePointerDown = (e: PointerEvent<SVGSVGElement>) => {
    setIsDragging(true)
    dragOrigin.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: PointerEvent<SVGSVGElement>) => {
    if (!isDragging || !dragOrigin.current) return
    const dx = (e.clientX - dragOrigin.current.x) / zoom
    const dy = (e.clientY - dragOrigin.current.y) / zoom
    setPan({
      x: Math.max(-240, Math.min(240, dragOrigin.current.panX + dx)),
      y: Math.max(-240, Math.min(240, dragOrigin.current.panY + dy)),
    })
  }

  const handlePointerUp = (e: PointerEvent<SVGSVGElement>) => {
    setIsDragging(false)
    dragOrigin.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  const handleSelectStation = (hub: HubNode) => {
    setSelectedHubCode(hub.code)
  }

  const handleSearchChange = (value: string) => {
    setSearchQuery(value)
    if (!topology || !value.trim()) return
    const q = value.trim().toLowerCase()
    const firstMatch = topology.hubs.find(
      (h) =>
        h.code.toLowerCase() === q ||
        h.city.toLowerCase().includes(q) ||
        h.name.toLowerCase().includes(q),
    )
    if (firstMatch) {
      setSelectedHubCode(firstMatch.code)
    }
  }

  // Transform coordinates around SVG center (385, 365)
  const cxCenter = 385
  const cyCenter = 365
  const mapTransform = `translate(${cxCenter}, ${cyCenter}) scale(${zoom}) translate(${-cxCenter + pan.x}, ${-cyCenter + pan.y})`
  const invScale = 1 / Math.sqrt(zoom)
  const trainsRunning = animateTrains && !reducedMotion

  if (!topology) {
    return (
      <div className="empty-state">
        Loading 20-hub Indian railway schematic topology from Python backend...
      </div>
    )
  }

  const hubMap = new Map(topology.hubs.map((h) => [h.code, h]))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* Mandatory Simulation Disclaimer */}
      <div className="callout-disclaimer" role="note">
        Illustrative railway network — simulated routes, not live railway operations.
      </div>

      {/* Controls Toolbar: Search + Zoom/Pan + Train Animation + Graph Connectivity */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.65rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: '1 1 240px', maxWidth: 360 }}>
          <div style={{ position: 'relative', width: '100%' }}>
            <Search
              size={14}
              color="#64748B"
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }}
            />
            <input
              type="search"
              aria-label="Search railway hub station by code, city, or zone"
              placeholder="Search station (e.g. NDLS, Kochi, GHY)..."
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              style={{
                width: '100%',
                padding: '0.45rem 0.65rem 0.45rem 2rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-strong)',
                background: '#FFFFFF',
                color: 'var(--navy-primary)',
                fontSize: '0.82rem',
              }}
            />
          </div>
          {searchQuery && (
            <span className="mono" style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
              {matchingHubs.length}/20
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
          <StatusBadge tone={connectivity.connected ? 'ok' : 'error'}>
            {connectivity.connected
              ? `Connected: ${connectivity.reachableCount}/${connectivity.totalCount} Hubs`
              : `Disconnected (${connectivity.reachableCount}/${connectivity.totalCount})`}
          </StatusBadge>

          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '0.35rem 0.58rem', fontSize: '0.76rem' }}
            onClick={handleZoomIn}
            aria-label="Zoom in India map"
          >
            <ZoomIn size={14} />
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '0.35rem 0.58rem', fontSize: '0.76rem' }}
            onClick={handleZoomOut}
            aria-label="Zoom out India map"
          >
            <ZoomOut size={14} />
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '0.35rem 0.65rem', fontSize: '0.76rem' }}
            onClick={handleResetView}
            aria-label="Reset map zoom and pan"
          >
            <LocateFixed size={14} /> {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '0.35rem 0.65rem', fontSize: '0.76rem' }}
            onClick={() => setAnimateTrains((prev) => !prev)}
            disabled={reducedMotion}
            aria-label={trainsRunning ? 'Pause route markers' : 'Play route markers'}
          >
            {trainsRunning ? <Pause size={13} /> : <Play size={13} />}
            {trainsRunning ? 'Routes Active' : 'Routes Paused'}
          </button>
        </div>
      </div>

      {/* 6 Regional Corridor Colour Legend */}
      <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="button"
          onClick={() => setActiveGroupFilter(null)}
          style={{
            padding: '0.24rem 0.62rem',
            borderRadius: '999px',
            border: activeGroupFilter === null ? '1px solid #15243A' : '1px solid var(--border-strong)',
            background: activeGroupFilter === null ? '#15243A' : '#FFFFFF',
            color: activeGroupFilter === null ? '#FFFFFF' : 'var(--text-secondary)',
            fontSize: '0.72rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          All 6 Corridors ({topology.corridors.length})
        </button>
        {CORRIDOR_GROUPS.map((cg) => {
          const active = activeGroupFilter === cg.group
          return (
            <button
              key={cg.group}
              type="button"
              onClick={() => setActiveGroupFilter(active ? null : cg.group)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.24rem 0.62rem',
                borderRadius: '999px',
                border: active ? `1px solid ${cg.color}` : '1px solid var(--border-subtle)',
                background: active ? `${cg.color}22` : '#FFFFFF',
                color: 'var(--navy-primary)',
                fontSize: '0.72rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: '50%',
                  background: cg.color,
                  display: 'inline-block',
                }}
              />
              {cg.group}
            </button>
          )
        })}
      </div>

      {/* Dark Railway Navy Interactive Schematic Canvas */}
      <div
        style={{
          background: 'radial-gradient(circle at 42% 44%, #1D3557 0%, #15243A 58%, #0E1828 100%)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid rgba(57, 120, 246, 0.28)',
          padding: '0.5rem',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <svg
          viewBox="90 60 590 615"
          style={{
            width: '100%',
            height: 'auto',
            maxHeight: compact ? 390 : 540,
            display: 'block',
            cursor: isDragging ? 'grabbing' : 'grab',
            touchAction: 'none',
            userSelect: 'none',
          }}
          role="img"
          aria-label="Interactive 20-hub India railway network map with six regional corridor colors"
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <defs>
            <radialGradient id="hubGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(57, 120, 246, 0.45)" />
              <stop offset="100%" stopColor="rgba(57, 120, 246, 0)" />
            </radialGradient>
          </defs>

          <g transform={mapTransform}>
            {/* Subtle Coordinate Graticule */}
            {[150, 250, 350, 450, 550].map((gx) => (
              <line key={`vx-${gx}`} x1={gx} y1={70} x2={gx} y2={665} stroke="rgba(148,163,184,0.08)" strokeWidth={1 * invScale} />
            ))}
            {[150, 250, 350, 450, 550].map((gy) => (
              <line key={`hy-${gy}`} x1={110} y1={gy} x2={650} y2={gy} stroke="rgba(148,163,184,0.08)" strokeWidth={1 * invScale} />
            ))}

            {/* India Geographic Silhouette */}
            <path
              d={INDIA_OUTLINE_PATH}
              fill="rgba(17, 32, 56, 0.9)"
              stroke="rgba(125, 211, 252, 0.34)"
              strokeWidth={2.2 * invScale}
              strokeLinejoin="round"
            />

            {/* 6-Coloured Railway Corridors + Animated Train Markers */}
            {topology.corridors.map((edge, idx) => {
              const src = hubMap.get(edge.source)
              const dst = hubMap.get(edge.target)
              if (!src || !dst) return null

              const groupVisible = !activeGroupFilter || edge.corridor_group === activeGroupFilter
              const hasTraffic =
                (statsByCode.get(src.code)?.booking_count ?? 0) > 0 &&
                (statsByCode.get(dst.code)?.booking_count ?? 0) > 0
              const color = edge.color || '#3978F6'

              return (
                <g key={edge.id} opacity={groupVisible ? 1 : 0.16}>
                  <line
                    x1={src.svg_x}
                    y1={src.svg_y}
                    x2={dst.svg_x}
                    y2={dst.svg_y}
                    stroke={color}
                    strokeWidth={(hasTraffic ? 3 : 2) * invScale}
                    strokeOpacity={hasTraffic ? 0.9 : 0.65}
                    strokeLinecap="round"
                  />
                  {trainsRunning && groupVisible && (idx % 2 === 0 || hasTraffic) && (
                    <circle r={3.4 * invScale} fill="#FFFFFF" stroke={color} strokeWidth={1.6 * invScale}>
                      <animateMotion
                        dur={`${3.4 + (idx % 5) * 0.7}s`}
                        begin={`${(idx % 6) * 0.45}s`}
                        repeatCount="indefinite"
                        path={
                          idx % 2 === 0
                            ? `M ${src.svg_x} ${src.svg_y} L ${dst.svg_x} ${dst.svg_y}`
                            : `M ${dst.svg_x} ${dst.svg_y} L ${src.svg_x} ${src.svg_y}`
                        }
                      />
                    </circle>
                  )}
                </g>
              )
            })}

            {/* 20 Hub Station Nodes */}
            {topology.hubs.map((hub) => {
              const stat = statsByCode.get(hub.code)
              const count = stat?.booking_count ?? 0
              const baseR =
                maxBookings > 0 && count > 0
                  ? 6.5 + (count / maxBookings) * 6.5
                  : hub.tier === 'mega'
                    ? 7.5
                    : hub.tier === 'major'
                      ? 6
                      : 5
              const r = baseR * invScale
              const isSelected = hub.code === selectedHubCode
              const isMatch = matchingCodes.has(hub.code)

              return (
                <g
                  key={hub.code}
                  role="button"
                  tabIndex={0}
                  aria-label={`${hub.name} (${hub.code}), ${hub.city}`}
                  style={{ cursor: 'pointer', opacity: isMatch ? 1 : 0.25 }}
                  onClick={() => handleSelectStation(hub)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      handleSelectStation(hub)
                    }
                  }}
                >
                  {(count > 0 || isSelected) && (
                    <circle cx={hub.svg_x} cy={hub.svg_y} r={r * 2.1} fill="url(#hubGlow)" />
                  )}
                  <circle
                    cx={hub.svg_x}
                    cy={hub.svg_y}
                    r={r}
                    fill={isSelected ? '#F5A623' : count > 0 ? '#12B8A6' : '#3978F6'}
                    stroke="#FFFFFF"
                    strokeWidth={(isSelected ? 2.4 : 1.6) * invScale}
                  />
                  <text
                    x={hub.svg_x + 9 * invScale}
                    y={hub.svg_y + 3.5 * invScale}
                    fill={isSelected ? '#FDE68A' : '#E2E8F0'}
                    fontSize={10.5 * invScale}
                    fontFamily="monospace"
                    fontWeight={isSelected || hub.tier === 'mega' ? '700' : '500'}
                  >
                    {hub.code}
                  </text>
                </g>
              )
            })}
          </g>
        </svg>

        <div
          style={{
            position: 'absolute',
            bottom: 10,
            right: 12,
            fontSize: '0.68rem',
            color: '#94A3B8',
            background: 'rgba(14, 24, 40, 0.78)',
            padding: '0.2rem 0.55rem',
            borderRadius: '6px',
            pointerEvents: 'none',
          }}
        >
          Drag to pan • Scroll or + / − to zoom • Click hub for details
        </div>
      </div>

      {/* Selected Station Detail Panel */}
      <div
        style={{
          padding: '0.85rem 1rem',
          borderRadius: 'var(--radius-md)',
          background: 'var(--bg-surface-alt)',
          border: '1px solid var(--border-subtle)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.75rem',
        }}
      >
        <div>
          <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--navy-primary)' }}>
            {selectedHub ? `${selectedHub.name} (${selectedHub.code})` : selectedHubCode}
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
            {selectedHub
              ? `${selectedHub.city} • ${selectedHub.zone} Zone • Tier: ${selectedHub.tier.toUpperCase()} • ${connectedCorridorsForSelected.length} linked corridor(s)`
              : 'Select any of the 20 hubs'}
          </div>
        </div>
        <div className="mono" style={{ fontSize: '0.78rem', color: 'var(--ink-blue)', fontWeight: 600 }}>
          {selectedStat
            ? `Simulated: ${selectedStat.booking_count.toLocaleString()} bookings • ${selectedStat.memory_accesses.toLocaleString()} mem ops • ${(selectedStat.io_bytes / 1024).toFixed(1)} KB I/O`
            : 'No simulated workload trace active for hub metrics'}
        </div>
      </div>
    </div>
  )
}
