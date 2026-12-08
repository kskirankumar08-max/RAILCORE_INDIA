import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { apiClient } from '../src/api/client'
import { PerformanceAnalyticsPage } from '../src/features/analytics-history/PerformanceAnalyticsPage'
import { CacheMemoryLabPage } from '../src/features/cache-hierarchy/CacheMemoryLabPage'
import { IEEE754FareLabPage } from '../src/features/floating-point/IEEE754FareLabPage'
import { IOInterfacingLabPage } from '../src/features/io-interfacing/IOInterfacingLabPage'
import { ParallelProcessingLabPage } from '../src/features/parallel-cores/ParallelProcessingLabPage'
import { VirtualMemoryLabPage } from '../src/features/virtual-memory/VirtualMemoryLabPage'
import { CommandOverviewPage } from '../src/pages/CommandOverviewPage'
import { ExperimentsPage } from '../src/pages/ExperimentsPage'
import { WorkloadGeneratorPage } from '../src/pages/WorkloadGeneratorPage'
import { MOCK_TOPOLOGY_20_HUBS } from './fixtures/mockTopology'

describe('Dashboard & COA Labs UI States (Mocked API)', () => {
  it('shows dashes rather than fabricated zeroes on empty overview dashboard, then handles API error', async () => {
    vi.spyOn(apiClient, 'getNetwork').mockResolvedValue(MOCK_TOPOLOGY_20_HUBS)
    vi.spyOn(apiClient, 'getAnalyticsOverview').mockResolvedValue({
      total_experiments: 0,
      completed_results: 0,
      avg_l1_hit_ratio: null,
      avg_l2_hit_ratio: null,
      avg_tlb_hit_ratio: null,
      avg_amat_cycles: null,
      avg_effective_cpi: null,
      total_page_faults: 0,
      avg_io_cpu_utilization: null,
      avg_parallel_speedup: null,
      recent_experiments: [],
    })
    vi.spyOn(apiClient, 'listExperiments').mockResolvedValue({ total: 0, items: [] })

    render(
      <MemoryRouter>
        <CommandOverviewPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText(/No SQLite simulation metrics recorded yet/i)).toBeInTheDocument()
    const dashes = screen.getAllByText('—')
    expect(dashes.length).toBeGreaterThanOrEqual(7)
  })

  it('displays error banner when dashboard telemetry fails to load', async () => {
    vi.spyOn(apiClient, 'getNetwork').mockRejectedValue(new Error('Network offline'))
    vi.spyOn(apiClient, 'getAnalyticsOverview').mockRejectedValue(new Error('Network offline'))
    vi.spyOn(apiClient, 'listExperiments').mockResolvedValue({ total: 0, items: [] })

    render(
      <MemoryRouter>
        <CommandOverviewPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Network offline')).toBeInTheDocument()
  })

  it('runs Cache Simulation in CacheMemoryLabPage and renders metrics + bit segments', async () => {
    vi.spyOn(apiClient, 'simulateCache').mockResolvedValue({
      experiment_id: 'exp-cache-1',
      total_accesses: 400,
      total_stall_cycles: 4420,
      total_execution_cycles: 5563,
      amat_cycles: 12.05,
      estimated_cpi: 4.8675,
      l2_local_miss_ratio: 0.2667,
      ram_accesses: 24,
      private_l1_per_thread: false,
      l1: {
        level: 'L1',
        num_blocks: 512,
        num_sets: 128,
        offset_bits: 5,
        index_bits: 7,
        tag_bits: 20,
        hits: 310,
        misses: 90,
        hit_ratio: 0.775,
        miss_ratio: 0.225,
        evictions: 12,
        write_backs: 4,
        write_through_writes: 0,
      },
      l2: {
        level: 'L2',
        num_blocks: 4096,
        num_sets: 512,
        offset_bits: 6,
        index_bits: 9,
        tag_bits: 17,
        hits: 66,
        misses: 24,
        hit_ratio: 0.7333,
        miss_ratio: 0.2667,
        evictions: 0,
        write_backs: 0,
        write_through_writes: 0,
      },
      trace_sample: [],
      timing_assumptions: {},
    })

    render(<CacheMemoryLabPage />)
    fireEvent.click(screen.getByRole('button', { name: /Run Cache Simulation/i }))

    expect(await screen.findByText('77.50%')).toBeInTheDocument()
    expect(screen.getByText('12.050')).toBeInTheDocument()
  })

  it('renders Virtual Memory, IEEE 754, I/O & DMA, Parallel, Analytics, Workload, and Experiments pages cleanly', async () => {
    vi.spyOn(apiClient, 'getNetwork').mockResolvedValue(MOCK_TOPOLOGY_20_HUBS)
    vi.spyOn(apiClient, 'getAnalyticsOverview').mockResolvedValue({
      total_experiments: 1,
      completed_results: 1,
      avg_l1_hit_ratio: 0.82,
      avg_l2_hit_ratio: 0.75,
      avg_tlb_hit_ratio: 0.91,
      avg_amat_cycles: 9.5,
      avg_effective_cpi: 3.1,
      total_page_faults: 3,
      avg_io_cpu_utilization: 96.2,
      avg_parallel_speedup: 2.8,
      recent_experiments: [],
    })
    vi.spyOn(apiClient, 'listExperiments').mockResolvedValue({
      total: 1,
      items: [
        {
          id: 'exp-1234',
          name: 'Peak, "Tatkal" Run',
          description: 'Unified run',
          module: 'unified',
          seed: 42,
          config: {},
          status: 'completed',
          created_at: '2026-12-07T15:00:00Z',
          updated_at: '2026-12-07T15:00:00Z',
        },
      ],
    })

    const v1 = render(<VirtualMemoryLabPage />)
    expect(screen.getByRole('button', { name: /Run VM Simulation/i })).toBeInTheDocument()
    v1.unmount()

    const v2 = render(<IEEE754FareLabPage />)
    expect(screen.getByRole('button', { name: /Evaluate binary32 Fare/i })).toBeInTheDocument()
    v2.unmount()

    const v3 = render(<IOInterfacingLabPage />)
    expect(screen.getByRole('button', { name: /Compare PIO vs Interrupt vs DMA/i })).toBeInTheDocument()
    v3.unmount()

    const v4 = render(<ParallelProcessingLabPage />)
    expect(screen.getByRole('button', { name: /Run 1\/2\/4\/8-Core Simulation/i })).toBeInTheDocument()
    v4.unmount()

    const v5 = render(<PerformanceAnalyticsPage />)
    expect(await screen.findByText(/82\.0%/)).toBeInTheDocument()
    v5.unmount()

    const v6 = render(<WorkloadGeneratorPage />)
    expect(screen.getByRole('button', { name: /Generate Workload Trace/i })).toBeInTheDocument()
    v6.unmount()

    render(<ExperimentsPage />)
    expect(await screen.findByText('Peak, "Tatkal" Run')).toBeInTheDocument()
    const exportAllLink = screen.getByRole('link', { name: /Export All CSV/i })
    expect(exportAllLink).toHaveAttribute('href', '/api/v1/experiments/export/csv')
  })

  it('submits optional arrival_rate_rps in WorkloadGeneratorPage and displays arrival timestamps', async () => {
    vi.spyOn(apiClient, 'getNetwork').mockResolvedValue(MOCK_TOPOLOGY_20_HUBS)
    const genSpy = vi.spyOn(apiClient, 'generateWorkload').mockResolvedValue({
      summary: {
        seed: 42,
        pattern: 'peak',
        booking_count: 10,
        total_memory_accesses: 80,
        read_count: 60,
        write_count: 20,
        unique_pages_touched: 8,
        unique_cache_lines_touched: 16,
        total_io_bytes: 16384,
        trace_digest: 'abc123',
        hub_stats: [],
        train_count: 2000,
        hot_train_count: 200,
        hot_train_share_actual: 0.72,
        operation_counts: { seat_availability: 4 },
        offered_arrival_rate_rps: 250,
        simulated_arrival_window_seconds: 0.04,
      },
      bookings_preview: [
        {
          booking_id: 'PNR-0001',
          sequence_no: 0,
          thread_id: 0,
          hub_code: 'NDLS',
          corridor_id: 'NDLS-BCT',
          train_number: '12951',
          train_name: 'Mumbai Rajdhani',
          coach_class: '2A',
          distance_km: 1384,
          passenger_count: 2,
          surge_factor: 1.0,
          fare_input_base: 2950,
          io_bytes: 2048,
          access_count: 8,
          arrival_time_seconds: 0.004,
        },
      ],
      memory_trace_preview: [],
      fare_inputs_preview: [],
      io_requests_preview: [],
    })

    render(<WorkloadGeneratorPage />)
    fireEvent.change(screen.getByLabelText(/Offered Arrival Rate/i), {
      target: { value: '250' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Generate Workload Trace/i }))

    expect(await screen.findByText('250.0 req/s')).toBeInTheDocument()
    expect(screen.getByText('0.0040s')).toBeInTheDocument()
    expect(genSpy).toHaveBeenCalledWith(expect.objectContaining({ arrival_rate_rps: 250 }))
  })

  it('toggles secondary-storage I/O mode in VirtualMemoryLabPage and displays storage breakdown', async () => {
    const vmSpy = vi.spyOn(apiClient, 'simulateVirtualMemory').mockResolvedValue({
      experiment_id: null,
      total_translations: 100,
      tlb_hits: 90,
      tlb_misses: 10,
      tlb_hit_ratio: 0.9,
      tlb_miss_ratio: 0.1,
      page_table_hits: 7,
      page_faults: 3,
      page_fault_rate: 0.03,
      frame_evictions: 0,
      dirty_evictions: 0,
      avg_translation_cycles: 3083.5,
      effective_access_time_cycles: 3083.5,
      total_vm_stall_cycles: 308350,
      tlb_lookup_cycles: 100,
      page_table_walk_cycles_total: 250,
      storage_model_enabled: true,
      storage_io_mode: 'dma_cycle_stealing',
      page_fault_storage_transfers: 3,
      page_fault_storage_elapsed_cycles: 308100,
      page_fault_storage_cpu_busy_cycles: 900,
      page_fault_storage_bus_contention_cycles: 3072,
      offset_bits: 12,
      vpn_bits: 20,
      tlb_snapshot: [],
      page_table_snapshot: [],
      frame_table_snapshot: [],
      translation_trace_sample: [],
      replacement_history: [],
      timing_assumptions: {},
    })

    render(<VirtualMemoryLabPage />)
    fireEvent.click(screen.getByLabelText(/Use Secondary-Storage I\/O Model for Page Faults/i))
    fireEvent.click(screen.getByRole('button', { name: /Run VM Simulation/i }))

    expect(await screen.findByText(/Simulated secondary-storage activity via Python I\/O controller/i)).toBeInTheDocument()
    expect(screen.getByText((308100).toLocaleString())).toBeInTheDocument()
    expect(vmSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        vm: expect.objectContaining({
          use_io_storage_model: true,
          page_fault_io_mode: 'dma_cycle_stealing',
        }),
      }),
    )
  })
})
