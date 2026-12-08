import { useEffect, useState } from 'react'
import { Play } from 'lucide-react'
import { apiClient } from '../api/client'
import { MetricCard } from '../components/common/MetricCard'
import { SectionCard } from '../components/common/SectionCard'
import { StatusBadge } from '../components/common/StatusBadge'
import { checkNetworkConnectivity, IndiaRailwayMap } from '../features/network-map/IndiaRailwayMap'
import type { HubWorkloadStat, NetworkTopologyResponse, WorkloadPattern } from '../types/api'

export function IndiaNetworkPage() {
  const [topology, setTopology] = useState<NetworkTopologyResponse | null>(null)
  const [hubStats, setHubStats] = useState<HubWorkloadStat[]>([])
  const [pattern, setPattern] = useState<WorkloadPattern>('peak')
  const [loadingMap, setLoadingMap] = useState(true)
  const [loadingSim, setLoadingSim] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activeDigest, setActiveDigest] = useState<string | null>(null)

  useEffect(() => {
    setLoadingMap(true)
    apiClient
      .getNetwork()
      .then(setTopology)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'Failed to load India railway network'),
      )
      .finally(() => setLoadingMap(false))
  }, [])

  const handleSimulateNetworkLoad = async () => {
    setLoadingSim(true)
    setError(null)
    try {
      const res = await apiClient.generateWorkload({
        seed: 42,
        booking_count: 500,
        pattern,
        base_virtual_address: 0x10000000,
        working_set_pages: 64,
        page_size_bytes: 4096,
        thread_count: 4,
        preview_limit: 20,
        train_count: 2000,
        persist: false,
      })
      setHubStats(res.summary.hub_stats)
      setActiveDigest(res.summary.trace_digest)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to run workload overlay')
    } finally {
      setLoadingSim(false)
    }
  }

  const connectivity = topology
    ? checkNetworkConnectivity(topology.hubs, topology.corridors)
    : null
  const corridorGroups = topology
    ? new Set(topology.corridors.map((c) => c.corridor_group)).size
    : 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
      <div className="grid-metrics">
        <MetricCard
          label="Railway Hubs"
          value={topology ? topology.hubs.length : '—'}
          subtitle="Reconciled 20-station Indian schematic"
          accent="var(--accent-blue)"
        />
        <MetricCard
          label="Connected Corridors"
          value={topology ? topology.corridors.length : '—'}
          subtitle={`${corridorGroups || 6} regional corridor colours`}
          accent="var(--accent-teal)"
        />
        <MetricCard
          label="Graph Connectivity"
          value={
            connectivity
              ? connectivity.connected
                ? '100% Connected'
                : 'Partial'
              : '—'
          }
          subtitle={
            connectivity
              ? `${connectivity.reachableCount}/${connectivity.totalCount} hubs reachable`
              : 'Verifying links'
          }
          accent="var(--accent-green)"
        />
        <MetricCard
          label="Service Train Profiles"
          value={topology ? topology.trains.length : '—'}
          subtitle={activeDigest ? `Overlay Digest: ${activeDigest}` : 'Click Simulate Load to overlay'}
          accent="var(--accent-amber)"
        />
      </div>

      {error && <div className="error-banner">{error}</div>}

      <SectionCard
        title="Interactive India Railway Simulation Network"
        subtitle="Zoom, pan, filter corridor groups, and inspect simulated hub demand across 20 hubs"
        action={
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              aria-label="Select workload mode for network overlay"
              value={pattern}
              onChange={(e) => setPattern(e.target.value as WorkloadPattern)}
              style={{
                padding: '0.4rem 0.6rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-strong)',
                background: '#FFFFFF',
                fontSize: '0.8rem',
              }}
            >
              <option value="peak">Peak (Zipf 2,000-Train)</option>
              <option value="normal">Normal Load</option>
              <option value="tatkal_burst">Tatkal Burst</option>
              <option value="mixed">Mixed Load</option>
            </select>
            <button
              type="button"
              className="btn btn-primary"
              disabled={loadingSim || loadingMap}
              onClick={() => void handleSimulateNetworkLoad()}
            >
              <Play size={14} /> {loadingSim ? 'Simulating...' : 'Overlay Simulated Load'}
            </button>
          </div>
        }
      >
        <IndiaRailwayMap topology={topology} hubStats={hubStats} />
      </SectionCard>

      {topology && (
        <div className="grid-equal-two">
          <SectionCard
            title="20-Hub Station Inventory"
            subtitle="Traffic weights used by deterministic Python booking generator"
          >
            <div className="table-wrap" style={{ maxHeight: 360 }}>
              <table>
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Station</th>
                    <th>City / Zone</th>
                    <th>Tier</th>
                    <th>Simulated Bookings</th>
                  </tr>
                </thead>
                <tbody>
                  {topology.hubs.map((h) => {
                    const stat = hubStats.find((s) => s.hub_code === h.code)
                    return (
                      <tr key={h.code}>
                        <td className="mono" style={{ fontWeight: 700 }}>{h.code}</td>
                        <td>{h.name}</td>
                        <td style={{ color: 'var(--text-secondary)' }}>{h.city} ({h.zone})</td>
                        <td>
                          <StatusBadge tone={h.tier === 'mega' ? 'info' : 'ok'}>{h.tier}</StatusBadge>
                        </td>
                        <td className="mono">
                          {stat ? stat.booking_count.toLocaleString() : '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </SectionCard>

          <SectionCard
            title="Passenger Train Service Profiles"
            subtitle="Illustrative passenger train routes mapped onto corridors"
          >
            <div className="table-wrap" style={{ maxHeight: 360 }}>
              <table>
                <thead>
                  <tr>
                    <th>Train #</th>
                    <th>Service Name</th>
                    <th>Route</th>
                    <th>Category</th>
                    <th>Distance</th>
                  </tr>
                </thead>
                <tbody>
                  {topology.trains.map((t) => (
                    <tr key={t.train_number}>
                      <td className="mono">{t.train_number}</td>
                      <td>{t.name}</td>
                      <td className="mono">{t.origin} → {t.destination}</td>
                      <td><StatusBadge tone="pending">{t.category}</StatusBadge></td>
                      <td className="mono">{t.distance_km} km</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  )
}
