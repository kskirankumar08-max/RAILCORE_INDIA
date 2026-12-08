import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  checkNetworkConnectivity,
  IndiaRailwayMap,
} from '../src/features/network-map/IndiaRailwayMap'
import { MOCK_TOPOLOGY_20_HUBS } from './fixtures/mockTopology'

describe('Interactive 20-Hub India Railway Network Map', () => {
  it('verifies graph connectivity across all 20 hubs and detects disconnected graphs', () => {
    const ok = checkNetworkConnectivity(MOCK_TOPOLOGY_20_HUBS.hubs, MOCK_TOPOLOGY_20_HUBS.corridors)
    expect(ok).toEqual({ connected: true, reachableCount: 20, totalCount: 20 })

    const broken = checkNetworkConnectivity(
      MOCK_TOPOLOGY_20_HUBS.hubs,
      MOCK_TOPOLOGY_20_HUBS.corridors.filter((c) => c.source !== 'GHY' && c.target !== 'GHY'),
    )
    expect(broken.connected).toBe(false)
    expect(broken.reachableCount).toBe(19)
  })

  it('renders all 20 hubs, 6 corridor colors, honest disclaimer, search, zoom/pan reset, and inactive telemetry state', () => {
    render(<IndiaRailwayMap topology={MOCK_TOPOLOGY_20_HUBS} />)

    expect(
      screen.getByText(/Illustrative railway network — simulated routes, not live railway operations\./i),
    ).toBeInTheDocument()
    expect(screen.getByText('Connected: 20/20 Hubs')).toBeInTheDocument()

    // Verify all 6 corridor group legend buttons exist
    for (const label of [
      'Northern Trunk',
      'Western High-Density',
      'Central Diamond',
      'Eastern & Northeast',
      'East Coast Coromandel',
      'Southern Peninsula',
    ]) {
      expect(screen.getByRole('button', { name: new RegExp(label, 'i') })).toBeInTheDocument()
    }

    // Missing station activity displays honest inactive message, never fake zeroes
    expect(screen.getByText(/No simulated workload trace active for hub metrics/i)).toBeInTheDocument()

    // Search filters hubs and selects Ernakulam Junction (Kochi)
    const searchInput = screen.getByRole('searchbox', { name: /Search railway hub station/i })
    fireEvent.change(searchInput, { target: { value: 'Kochi' } })
    expect(screen.getByText('1/20')).toBeInTheDocument()
    expect(screen.getByText('Ernakulam Junction (ERS)')).toBeInTheDocument()

    // Clear search and click Mumbai CSMT marker
    fireEvent.change(searchInput, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: /Mumbai CSMT \(CSMT\)/i }))
    expect(screen.getByText('Mumbai CSMT (CSMT)')).toBeInTheDocument()

    // Zoom in, zoom out, reset
    expect(screen.getByRole('button', { name: /Reset map zoom and pan/i })).toHaveTextContent('100%')
    fireEvent.click(screen.getByRole('button', { name: /Zoom in India map/i }))
    expect(screen.getByRole('button', { name: /Reset map zoom and pan/i })).toHaveTextContent('135%')
    fireEvent.click(screen.getByRole('button', { name: /Reset map zoom and pan/i }))
    expect(screen.getByRole('button', { name: /Reset map zoom and pan/i })).toHaveTextContent('100%')

    // Toggle corridor filter
    fireEvent.click(screen.getByRole('button', { name: /Southern Peninsula/i }))
    fireEvent.click(screen.getByRole('button', { name: /All 6 Corridors/i }))
  })

  it('respects prefers-reduced-motion by pausing animated route markers', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList)

    render(<IndiaRailwayMap topology={MOCK_TOPOLOGY_20_HUBS} />)
    const routeToggle = screen.getByRole('button', { name: /route markers/i })
    expect(routeToggle).toBeDisabled()
    expect(routeToggle).toHaveTextContent('Routes Paused')
  })
})
