import type { HubWorkloadStat, NetworkTopologyResponse } from '../../types/api'
import { SectionCard } from '../../components/common/SectionCard'
import { StatusBadge } from '../../components/common/StatusBadge'
import { IndiaRailwayMap } from './IndiaRailwayMap'

interface HubNetworkPreviewProps {
  topology: NetworkTopologyResponse | null
  hubStats: HubWorkloadStat[]
}

export function HubNetworkPreview({ topology, hubStats }: HubNetworkPreviewProps) {
  return (
    <SectionCard
      title="Indian Rail 20-Hub Network (Simulation Driver)"
      subtitle="Connected 6-corridor schematic topology overlaid with Python workload stats"
      action={
        <StatusBadge tone={hubStats.length > 0 ? 'ok' : 'info'}>
          {hubStats.length > 0 ? 'Trace Overlay Active' : '20 Hubs Ready'}
        </StatusBadge>
      }
    >
      <IndiaRailwayMap topology={topology} hubStats={hubStats} compact />
    </SectionCard>
  )
}
