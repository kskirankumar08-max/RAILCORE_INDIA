export type ModuleType =
  | 'workload'
  | 'cache'
  | 'virtual_memory'
  | 'floating_point'
  | 'io_controller'
  | 'parallel'
  | 'unified'

export type WorkloadPattern =
  | 'mixed'
  | 'tatkal_burst'
  | 'sequential_scan'
  | 'random_pnr'
  | 'normal'
  | 'peak'
export type MemoryOperation = 'READ' | 'WRITE'

export type MappingPolicy = 'direct_mapped' | 'set_associative' | 'fully_associative'
export type ReplacementPolicy = 'fifo' | 'lru' | 'random'
export type WritePolicy = 'write_through' | 'write_back'
export type PageReplacementPolicy = 'fifo' | 'lru'
export type IOMode = 'programmed_io' | 'interrupt_driven' | 'dma_cycle_stealing' | 'dma_burst'

export interface HealthResponse {
  status: string
  service: string
  version: string
  db_status: string
  db_path: string
}

export interface ModuleDescriptor {
  id: string
  name: string
  phase: number
  implemented: boolean
  summary: string
}

export interface MetaResponse {
  project: string
  title: string
  version: string
  current_phase: number
  modules: ModuleDescriptor[]
}

export interface HubNode {
  code: string
  name: string
  city: string
  zone: string
  latitude: number
  longitude: number
  svg_x: number
  svg_y: number
  tier: string
  weight: number
}

export interface CorridorEdge {
  id: string
  source: string
  target: string
  distance_km: number
  corridor_name: string
  corridor_group: string
  color: string
}

export interface TrainServiceProfile {
  train_number: string
  name: string
  category: string
  origin: string
  destination: string
  corridor_id: string
  distance_km: number
  base_rate_per_km: number
}

export interface NetworkTopologyResponse {
  hubs: HubNode[]
  corridors: CorridorEdge[]
  trains: TrainServiceProfile[]
}

export interface WorkloadConfig {
  seed: number
  booking_count: number
  pattern: WorkloadPattern
  hub_filter?: string[] | null
  base_virtual_address: number
  working_set_pages: number
  page_size_bytes: number
  thread_count: number
  preview_limit: number
  train_count?: number
  hot_train_fraction?: number
  hot_request_share?: number
  target_memory_accesses?: number | null
  arrival_rate_rps?: number | null
}

export interface WorkloadGenerateRequest extends WorkloadConfig {
  persist: boolean
  experiment_name?: string | null
}

export interface BookingEvent {
  booking_id: string
  sequence_no: number
  thread_id: number
  hub_code: string
  corridor_id: string
  train_number: string
  train_name: string
  coach_class: string
  distance_km: number
  passenger_count: number
  surge_factor: number
  fare_input_base: number
  io_bytes: number
  access_count: number
  arrival_time_seconds?: number | null
}

export interface MemoryAccessOp {
  step: number
  thread_id: number
  booking_id: string
  hub_code: string
  op: MemoryOperation
  virtual_address: number
  virtual_address_hex: string
  size_bytes: number
  region: string
}

export interface FareInput {
  booking_id: string
  distance_km: number
  base_rate_per_km: number
  class_multiplier: number
  surge_factor: number
  convenience_fee: number
  gst_rate: number
}

export interface IOTransferRequest {
  booking_id: string
  operation: string
  bytes_count: number
  blocks_count: number
}

export interface HubWorkloadStat {
  hub_code: string
  hub_name: string
  booking_count: number
  memory_accesses: intOrNum
  io_bytes: number
  avg_fare_inr: number
}

type intOrNum = number

export interface WorkloadSummary {
  seed: number
  pattern: WorkloadPattern
  booking_count: number
  total_memory_accesses: number
  read_count: number
  write_count: number
  unique_pages_touched: number
  unique_cache_lines_touched: number
  total_io_bytes: number
  trace_digest: string
  hub_stats: HubWorkloadStat[]
  train_count?: number
  hot_train_count?: number
  hot_train_share_actual?: number
  operation_counts?: Record<string, number>
  offered_arrival_rate_rps?: number | null
  simulated_arrival_window_seconds?: number | null
}

export interface WorkloadTraceResponse {
  experiment_id: string | null
  config: WorkloadConfig
  summary: WorkloadSummary
  bookings_preview: BookingEvent[]
  memory_trace_preview: MemoryAccessOp[]
  fare_inputs_preview: FareInput[]
  io_requests_preview: IOTransferRequest[]
}

// Phase 2: Cache Memory Hierarchy
export interface CacheLevelConfig {
  size_kb: number
  block_size_bytes: number
  associativity: number
  mapping_policy: MappingPolicy
  replacement_policy: ReplacementPolicy
  write_policy: WritePolicy
  hit_latency_cycles: number
}

export interface CacheConfig {
  l1: CacheLevelConfig
  l2: CacheLevelConfig
  ram_latency_cycles: number
  base_cpi: number
  mem_accesses_per_instruction: number
  private_l1_per_thread: boolean
  random_seed: number
}

export interface CacheSimulationRequest {
  workload: WorkloadConfig
  cache: CacheConfig
  trace_limit?: number
  persist?: boolean
  experiment_name?: string | null
}

export interface CacheTraceStep {
  step: number
  thread_id: number
  op: string
  address: number
  address_hex: string
  tag_hex: string
  set_index: number
  offset: number
  l1_hit: boolean
  l2_hit: boolean
  ram_access: boolean
  write_back_l1: boolean
  write_back_l2: boolean
  access_cycles: number
}

export interface CacheLevelStats {
  level: 'L1' | 'L2'
  hits: number
  misses: number
  hit_ratio: number
  miss_ratio: number
  evictions: number
  write_backs: number
  write_through_writes: number
  num_blocks: number
  num_sets: number
  offset_bits: number
  index_bits: number
  tag_bits: number
}

export interface CacheSimulationResult {
  experiment_id: string | null
  l1: CacheLevelStats
  l2: CacheLevelStats
  l2_local_miss_ratio: number
  ram_accesses: number
  total_accesses: number
  total_stall_cycles: number
  amat_cycles: number
  estimated_cpi: number
  total_execution_cycles: number
  private_l1_per_thread: boolean
  trace_sample: CacheTraceStep[]
  timing_assumptions: Record<string, string | number>
}

export interface CacheComparisonVariant {
  label: string
  cache: CacheConfig
}

export interface CacheComparisonRequest {
  workload: WorkloadConfig
  variants: CacheComparisonVariant[]
}

export interface CacheComparisonPoint {
  label: string
  l1_hit_ratio: number
  l2_hit_ratio: number
  amat_cycles: number
  estimated_cpi: number
  write_backs: number
  evictions: number
}

export interface CacheComparisonResponse {
  workload_digest: string
  total_accesses: number
  points: CacheComparisonPoint[]
}

// Phase 2: Virtual Memory & TLB
export interface VirtualMemoryConfig {
  page_size_bytes: number
  physical_frames: number
  tlb_entries: number
  replacement_policy: PageReplacementPolicy
  tlb_replacement_policy: PageReplacementPolicy
  tlb_hit_cycles: number
  page_table_walk_cycles: number
  page_fault_penalty_cycles: number
  use_io_storage_model?: boolean
  page_fault_io_mode?: IOMode
}

export interface VirtualMemoryRequest {
  workload: WorkloadConfig
  vm: VirtualMemoryConfig
  trace_limit?: number
  persist?: boolean
  experiment_name?: string | null
}

export interface TLBEntrySnapshot {
  vpn: number
  vpn_hex: string
  pfn: number
  dirty: boolean
}

export interface PageTableEntrySnapshot {
  vpn: number
  vpn_hex: string
  pfn: number | null
  valid: boolean
  dirty: boolean
}

export interface PhysicalFrameSnapshot {
  pfn: number
  vpn: number | null
  occupied: boolean
  dirty: boolean
}

export interface PageReplacementEvent {
  step: number
  loaded_vpn_hex: string
  evicted_vpn_hex: string | null
  pfn: number
  dirty_writeback: boolean
}

export interface VMTranslationStep {
  step: number
  op: string
  virtual_address_hex: string
  vpn_hex: string
  offset_hex: string
  tlb_hit: boolean
  page_fault: boolean
  pfn: number
  physical_address_hex: string
  translation_cycles: number
}

export interface VirtualMemoryResult {
  experiment_id: string | null
  total_translations: number
  tlb_hits: number
  tlb_misses: number
  tlb_hit_ratio: number
  tlb_miss_ratio: number
  page_table_hits: number
  page_faults: number
  page_fault_rate: number
  frame_evictions: number
  dirty_evictions: number
  avg_translation_cycles: number
  effective_access_time_cycles: number
  total_vm_stall_cycles: number
  tlb_lookup_cycles?: number
  page_table_walk_cycles_total?: number
  storage_model_enabled?: boolean
  storage_io_mode?: IOMode | null
  page_fault_storage_transfers?: number
  page_fault_storage_elapsed_cycles?: number
  page_fault_storage_cpu_busy_cycles?: number
  page_fault_storage_bus_contention_cycles?: number
  offset_bits: number
  vpn_bits: number
  tlb_snapshot: TLBEntrySnapshot[]
  page_table_snapshot: PageTableEntrySnapshot[]
  frame_table_snapshot: PhysicalFrameSnapshot[]
  translation_trace_sample: VMTranslationStep[]
  replacement_history: PageReplacementEvent[]
  timing_assumptions: Record<string, string | number | boolean | null>
}

export interface VirtualMemoryComparisonResponse {
  workload_digest: string
  fifo: VirtualMemoryResult
  lru: VirtualMemoryResult
}

export interface MemoryPipelineRequest {
  workload: WorkloadConfig
  vm: VirtualMemoryConfig
  cache: CacheConfig
  trace_limit?: number
  persist?: boolean
  experiment_name?: string | null
}

export interface MemoryPipelineStep {
  step: number
  op: string
  virtual_address_hex: string
  physical_address_hex: string
  offset_hex: string
  tlb_hit: boolean
  page_fault: boolean
  l1_hit: boolean
  l2_hit: boolean
  ram_access: boolean
  vm_cycles: number
  cache_cycles: number
  combined_cycles: number
}

export interface MemoryPipelineResult {
  experiment_id: string | null
  workload_digest: string
  virtual_memory: VirtualMemoryResult
  cache: CacheSimulationResult
  combined_emat_cycles: number
  combined_total_cycles: number
  offset_preserved_all: boolean
  pipeline_sample: MemoryPipelineStep[]
  assumptions: Record<string, string>
}

// Phase 3: IEEE 754 Arithmetic & I/O Interfacing
export interface IEEE754Breakdown {
  value_decimal: string
  float32_value: number | null
  float32_repr: string
  hex_repr: string
  binary_32bit: string
  sign_bit: string
  exponent_bits: string
  exponent_biased: number
  exponent_unbiased: number
  mantissa_bits: string
  classification: string
}

export interface ArithmeticCalculateRequest {
  base_fare: string | number
  gst_percent: string | number
  tatkal_percent: string | number
  cancellation_percent: string | number
  batch_bookings: number
  inspect_value?: number | null
  persist?: boolean
  experiment_name?: string | null
}

export interface FareComponentComparison {
  label: string
  exact_decimal: string
  float32_value: number | null
  float32_repr: string
  abs_error: number | null
  relative_error_pct: number | null
  breakdown: IEEE754Breakdown
}

export interface ArithmeticCalculateResult {
  experiment_id: string | null
  demo_disclaimer: string
  components: FareComponentComparison[]
  total_payable_breakdown: IEEE754Breakdown
  total_payable_exact: string
  total_payable_float32: number | null
  total_payable_repr: string
  total_payable_abs_error: number | null
  refund_exact: string
  refund_float32: number | null
  refund_repr: string
  refund_abs_error: number | null
  batch_bookings: number
  batch_total_exact: string
  batch_total_float32: number | null
  batch_total_repr: string
  batch_abs_error: number | null
  batch_relative_error_pct: number | null
  overflow_detected: boolean
  underflow_detected: boolean
  subnormal_detected: boolean
  underflow_to_zero_detected: boolean
  underflow_details: string[]
  custom_inspection: IEEE754Breakdown | null
  formula_steps: string[]
}

export interface IOSimulationConfig {
  transfer_size_bytes: number
  word_size_bytes: number
  device_cycles_per_word: number
  cpu_setup_cycles: number
  isr_overhead_cycles_per_word: number
  dma_setup_completion_cycles: number
  dma_cycle_steal_cycles_per_word: number
  cpu_clock_mhz: number
}

export interface IOSimulateRequest {
  mode?: IOMode
  io: IOSimulationConfig
  persist?: boolean
  experiment_name?: string | null
}

export interface IOModeMetrics {
  experiment_id?: string | null
  mode: IOMode
  label: string
  total_bytes: number
  word_count: number
  total_transfer_cycles: number
  cpu_busy_cycles: number
  interrupt_overhead_cycles: number
  dma_overhead_cycles: number
  bus_contention_cycles: number
  useful_cpu_cycles_available: number
  cpu_cycles_saved_vs_pio: number
  cpu_availability_pct: number
  relative_efficiency_vs_pio: number
  effective_throughput_mbps: number
}

export interface IOTransferSizePoint {
  transfer_size_bytes: number
  size_label: string
  pio_cpu_busy_cycles: number
  interrupt_cpu_busy_cycles: number
  dma_cycle_steal_cpu_busy_cycles: number
  dma_cycle_steal_bus_cycles: number
  dma_burst_cpu_busy_cycles: number
}

export interface IOComparisonResponse {
  experiment_id: string | null
  config: IOSimulationConfig
  methods: IOModeMetrics[]
  size_scaling: IOTransferSizePoint[]
  best_cpu_efficiency_mode: IOMode
  explanation: string
  timing_assumptions: Record<string, string | number>
}

export interface DefaultConfigResponse {
  address_width_bits: number
  workload: WorkloadConfig
  cache: CacheConfig
  vm: VirtualMemoryConfig
  floating_point?: {
    base_fare: number
    gst_percent: number
    tatkal_percent: number
    cancellation_percent: number
    batch_bookings: number
  }
  io?: IOSimulationConfig
  parallel: {
    thread_count: number
    base_cpi: number
    coherence_penalty_cycles: number
    critical_section_fraction: number
  }
  report_reference_assumptions: Record<string, string>
}

export interface ExperimentCreate {
  name: string
  description: string
  module: ModuleType
  seed: number
  config: Record<string, unknown>
}

export interface ExperimentResponse {
  id: string
  name: string
  description: string
  module: ModuleType
  seed: number
  config: Record<string, unknown>
  status: string
  created_at: string
  updated_at: string
}

export interface ExperimentResultResponse {
  id: string
  experiment_id: string
  l1_hit_ratio: number | null
  l2_hit_ratio: number | null
  tlb_hit_ratio: number | null
  page_faults: number | null
  amat_cycles: number | null
  effective_cpi: number | null
  total_cpu_cycles: number | null
  fare_precision_error: number | null
  io_cpu_utilization: number | null
  parallel_speedup: number | null
  metrics: Record<string, unknown>
  created_at: string
}

export interface HubMetricResponse {
  id: number
  experiment_id: string
  hub_code: string
  corridor_id: string | null
  booking_count: number
  memory_accesses: number
  io_bytes: number
  avg_fare_inr: number
}

export interface ExperimentDetailResponse extends ExperimentResponse {
  results: ExperimentResultResponse[]
  hub_metrics: HubMetricResponse[]
}

export interface ExperimentListResponse {
  total: number
  items: ExperimentResponse[]
}

// Phase 4: Parallel Processing & Performance Analytics
export interface ParallelConfig {
  thread_count: 1 | 2 | 4 | 8
  base_cpi: number
  coherence_penalty_cycles: number
  critical_section_fraction: number
  sync_barrier_cycles_per_thread: number
  cpu_clock_mhz: number
}

export interface ParallelRequest {
  workload: WorkloadConfig
  cache: CacheConfig
  parallel: ParallelConfig
  persist?: boolean
  experiment_name?: string | null
}

export interface CoreCacheStat {
  core_id: number
  memory_accesses: number
  instructions_executed: number
  l1_hits: number
  l1_misses: number
  l1_hit_ratio: number
  l1_evictions: number
  l1_write_backs: number
  coherence_invalidations: number
  coherence_dirty_writebacks?: number
  shared_l2_contention_cycles?: number
  core_execution_cycles: number
}

export interface ThreadScalePoint {
  threads: number
  total_cycles: number
  throughput_bookings_per_sec: number
  throughput_mops_per_sec: number
  modelled_speedup: number
  measured_speedup?: number
  theoretical_amdahl_speedup: number
  modelled_efficiency_pct: number
  measured_efficiency_pct?: number
  theoretical_efficiency_pct: number
  l1_hit_ratio: number
  l1_coherence_invalidations: number
  coherence_dirty_writebacks?: number
  shared_l2_hit_ratio: number
  amat_cycles: number
}

export interface ParallelResult {
  experiment_id: string | null
  workload_digest: string
  active_threads: number
  serial_fraction: number
  parallel_fraction: number
  total_bookings: number
  total_memory_accesses: number
  core_stats: CoreCacheStat[]
  shared_l2_hits: number
  shared_l2_misses: number
  shared_l2_hit_ratio: number
  scaling_curve: ThreadScalePoint[]
  assumptions: Record<string, string | number>
}

export interface CPIComponentBreakdown {
  base_cpi: number
  cache_stall_cpi: number
  vm_stall_cpi: number
  io_stall_cpi: number
  coherence_stall_cpi: number
  effective_cpi: number
}

export interface UnifiedSimulationRequest {
  experiment_name: string
  workload: WorkloadConfig
  cache: CacheConfig
  vm: VirtualMemoryConfig
  io_mode: IOMode
  parallel: ParallelConfig
  persist: boolean
}

export interface UnifiedCycleBreakdown {
  base_compute_cycles: number
  cache_stall_cycles: number
  vm_stall_cycles: number
  io_cpu_cycles: number
  coherence_stall_cycles: number
}

export interface UnifiedSimulationResult {
  experiment_id: string | null
  workload_digest: string
  total_bookings: number
  total_memory_accesses: number
  l1_hit_ratio: number
  l2_hit_ratio: number
  amat_cycles: number
  tlb_hit_ratio: number
  page_faults: number
  fare_precision_error: number | null
  io_selected_mode: IOMode
  io_best_mode: IOMode
  io_cpu_availability_pct: number
  io_elapsed_transfer_cycles: number
  parallel_threads: number
  parallel_speedup: number
  parallel_efficiency_pct: number
  cpi_breakdown: CPIComponentBreakdown
  cycle_breakdown: UnifiedCycleBreakdown
  total_cpu_cycles: number
}

export interface SimulationJobStatus {
  job_id: string
  status: 'queued' | 'running' | 'committing' | 'completed' | 'cancelled' | 'failed'
  progress_pct: number
  stage: string
  experiment_id: string | null
  result: UnifiedSimulationResult | null
  error: string | null
}

export interface AnalyticsOverviewResponse {
  total_experiments: number
  completed_results: number
  avg_l1_hit_ratio: number | null
  avg_l2_hit_ratio: number | null
  avg_tlb_hit_ratio: number | null
  avg_amat_cycles: number | null
  avg_effective_cpi: number | null
  total_page_faults: number
  avg_io_cpu_utilization: number | null
  avg_parallel_speedup: number | null
  recent_experiments: Array<{
    id: string
    name: string
    module: string
    seed: number
    created_at: string
    l1_hit_ratio: number | null
    tlb_hit_ratio: number | null
    amat_cycles: number | null
    effective_cpi: number | null
    parallel_speedup: number | null
  }>
}

export interface AnalyticsSweepPoint {
  label: string
  primary_value: number
  secondary_value: number | null
  tertiary_value: number | null
}

export interface AnalyticsEightChartsResponse {
  workload_digest: string
  associativity_chart: AnalyticsSweepPoint[]
  replacement_policy_chart: AnalyticsSweepPoint[]
  block_size_chart: AnalyticsSweepPoint[]
  capacity_chart: AnalyticsSweepPoint[]
  tlb_size_chart: AnalyticsSweepPoint[]
  physical_frames_chart: AnalyticsSweepPoint[]
  io_modes_chart: AnalyticsSweepPoint[]
  parallel_threads_chart: AnalyticsSweepPoint[]
}
