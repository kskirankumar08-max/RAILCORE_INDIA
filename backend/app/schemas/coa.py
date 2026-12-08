from decimal import Decimal
from typing import Any, Literal
from pydantic import BaseModel, Field, model_validator

from app.schemas.common import (
    IOMode,
    MappingPolicy,
    PageReplacementPolicy,
    ReplacementPolicy,
    WritePolicy,
)
from app.schemas.workload import WorkloadConfig


class CacheLevelConfig(BaseModel):
    size_kb: int = Field(default=16, ge=1, le=16384)
    block_size_bytes: int = Field(default=32, ge=16, le=256)
    associativity: int = Field(default=4, ge=1, le=4096)
    mapping_policy: MappingPolicy = MappingPolicy.SET_ASSOCIATIVE
    replacement_policy: ReplacementPolicy = ReplacementPolicy.LRU
    write_policy: WritePolicy = WritePolicy.WRITE_BACK
    hit_latency_cycles: int = Field(default=1, ge=1, le=100)

    @model_validator(mode="after")
    def validate_cache_geometry(self) -> "CacheLevelConfig":
        if self.size_kb & (self.size_kb - 1) != 0:
            raise ValueError("size_kb must be a power of 2")
        if self.block_size_bytes & (self.block_size_bytes - 1) != 0:
            raise ValueError("block_size_bytes must be a power of 2")
        total_bytes = self.size_kb * 1024
        num_blocks = total_bytes // self.block_size_bytes
        if num_blocks < 1:
            raise ValueError("cache size must hold at least one block")

        if self.mapping_policy == MappingPolicy.DIRECT_MAPPED:
            if self.associativity != 1:
                object.__setattr__(self, "associativity", 1)
        elif self.mapping_policy == MappingPolicy.FULLY_ASSOCIATIVE:
            object.__setattr__(self, "associativity", num_blocks)
        else:
            if self.associativity & (self.associativity - 1) != 0:
                raise ValueError("associativity must be a power of 2")
            if self.associativity > num_blocks:
                raise ValueError("associativity cannot exceed total number of cache blocks")
            num_sets = num_blocks // self.associativity
            if num_sets < 1 or (num_sets & (num_sets - 1) != 0):
                raise ValueError("number of sets must be a power of 2")
        return self


class CacheConfig(BaseModel):
    l1: CacheLevelConfig = Field(
        default_factory=lambda: CacheLevelConfig(
            size_kb=16,
            block_size_bytes=32,
            associativity=4,
            mapping_policy=MappingPolicy.SET_ASSOCIATIVE,
            replacement_policy=ReplacementPolicy.LRU,
            write_policy=WritePolicy.WRITE_BACK,
            hit_latency_cycles=1,
        )
    )
    l2: CacheLevelConfig = Field(
        default_factory=lambda: CacheLevelConfig(
            size_kb=256,
            block_size_bytes=64,
            associativity=8,
            mapping_policy=MappingPolicy.SET_ASSOCIATIVE,
            replacement_policy=ReplacementPolicy.LRU,
            write_policy=WritePolicy.WRITE_BACK,
            hit_latency_cycles=12,  # 8 + 64/16
        )
    )
    ram_latency_cycles: int = Field(default=96, ge=10, le=2000)  # 80 + 64/4
    base_cpi: float = Field(default=1.0, gt=0, le=20.0)
    mem_accesses_per_instruction: float = Field(default=0.35, gt=0, le=2.0)
    private_l1_per_thread: bool = False
    random_seed: int = Field(default=42, ge=0, le=2_147_483_647)


class CacheSimulationRequest(BaseModel):
    workload: WorkloadConfig = Field(default_factory=WorkloadConfig)
    cache: CacheConfig = Field(default_factory=CacheConfig)
    trace_limit: int = Field(default=60, ge=1, le=500)
    persist: bool = False
    experiment_name: str | None = Field(default=None, max_length=120)


class CacheTraceStep(BaseModel):
    step: int
    thread_id: int
    op: str
    address: int
    address_hex: str
    tag_hex: str
    set_index: int
    offset: int
    l1_hit: bool
    l2_hit: bool
    ram_access: bool
    write_back_l1: bool
    write_back_l2: bool
    access_cycles: int


class CacheLevelStats(BaseModel):
    level: Literal["L1", "L2"]
    hits: int
    misses: int
    hit_ratio: float
    miss_ratio: float
    evictions: int
    write_backs: int
    write_through_writes: int = 0
    num_blocks: int = 0
    num_sets: int = 0
    offset_bits: int = 0
    index_bits: int = 0
    tag_bits: int = 0


class CacheSimulationResult(BaseModel):
    experiment_id: str | None = None
    l1: CacheLevelStats
    l2: CacheLevelStats
    l2_local_miss_ratio: float = 0.0
    ram_accesses: int
    total_accesses: int
    total_stall_cycles: int
    amat_cycles: float
    estimated_cpi: float = 1.0
    total_execution_cycles: int = 0
    private_l1_per_thread: bool = False
    trace_sample: list[CacheTraceStep] = Field(default_factory=list)
    timing_assumptions: dict[str, Any] = Field(default_factory=dict)


class CacheComparisonVariant(BaseModel):
    label: str
    cache: CacheConfig


class CacheComparisonRequest(BaseModel):
    workload: WorkloadConfig = Field(default_factory=WorkloadConfig)
    variants: list[CacheComparisonVariant] = Field(..., min_length=2, max_length=8)


class CacheComparisonPoint(BaseModel):
    label: str
    l1_hit_ratio: float
    l2_hit_ratio: float
    amat_cycles: float
    estimated_cpi: float
    write_backs: int
    evictions: int


class CacheComparisonResponse(BaseModel):
    workload_digest: str
    total_accesses: int
    points: list[CacheComparisonPoint]


class IOSimulationConfig(BaseModel):
    transfer_size_bytes: int = Field(default=4096, ge=4, le=16_777_216)
    word_size_bytes: int = Field(default=4, ge=1, le=64)
    device_cycles_per_word: int = Field(default=100, ge=1, le=10_000)
    cpu_setup_cycles: int = Field(default=0, ge=0, le=10_000)
    isr_overhead_cycles_per_word: int = Field(default=44, ge=1, le=10_000)
    dma_setup_completion_cycles: int = Field(default=300, ge=10, le=100_000)
    dma_cycle_steal_cycles_per_word: int = Field(default=1, ge=1, le=100)
    cpu_clock_mhz: float = Field(default=3000.0, gt=0, le=20_000.0)

    @model_validator(mode="after")
    def validate_word_alignment(self) -> "IOSimulationConfig":
        if self.transfer_size_bytes % self.word_size_bytes != 0:
            raise ValueError("transfer_size_bytes must be divisible by word_size_bytes")
        return self


class VirtualMemoryConfig(BaseModel):
    page_size_bytes: int = Field(default=4096, ge=512, le=65536)
    physical_frames: int = Field(default=64, ge=2, le=4096)
    tlb_entries: int = Field(default=16, ge=2, le=512)
    replacement_policy: PageReplacementPolicy = PageReplacementPolicy.LRU
    tlb_replacement_policy: PageReplacementPolicy = PageReplacementPolicy.LRU
    tlb_hit_cycles: int = Field(default=1, ge=1, le=20)
    page_table_walk_cycles: int = Field(default=25, ge=5, le=500)
    page_fault_penalty_cycles: int = Field(default=5000, ge=100, le=500_000)
    use_io_storage_model: bool = False
    page_fault_io_mode: IOMode = IOMode.DMA_CYCLE_STEALING
    io_timing: IOSimulationConfig | None = None

    @model_validator(mode="after")
    def validate_page_size(self) -> "VirtualMemoryConfig":
        if self.page_size_bytes & (self.page_size_bytes - 1) != 0:
            raise ValueError("page_size_bytes must be a power of 2")
        if self.physical_frames * self.page_size_bytes > 0x1_0000_0000:
            raise ValueError("Physical memory capacity exceeds 32-bit address space (4 GiB)")
        word_bytes = self.io_timing.word_size_bytes if self.io_timing else 4
        if self.use_io_storage_model and self.page_size_bytes % word_bytes != 0:
            raise ValueError("page_size_bytes must be divisible by storage word_size_bytes")
        return self


class VirtualMemoryRequest(BaseModel):
    workload: WorkloadConfig = Field(default_factory=WorkloadConfig)
    vm: VirtualMemoryConfig = Field(default_factory=VirtualMemoryConfig)
    trace_limit: int = Field(default=60, ge=1, le=500)
    persist: bool = False
    experiment_name: str | None = Field(default=None, max_length=120)


class TLBEntrySnapshot(BaseModel):
    vpn: int
    vpn_hex: str
    pfn: int
    dirty: bool


class PageTableEntrySnapshot(BaseModel):
    vpn: int
    vpn_hex: str
    pfn: int | None
    valid: bool
    dirty: bool


class PhysicalFrameSnapshot(BaseModel):
    pfn: int
    vpn: int | None
    occupied: bool
    dirty: bool


class PageReplacementEvent(BaseModel):
    step: int
    loaded_vpn_hex: str
    evicted_vpn_hex: str | None
    pfn: int
    dirty_writeback: bool


class VMTranslationStep(BaseModel):
    step: int
    op: str
    virtual_address_hex: str
    vpn_hex: str
    offset_hex: str
    tlb_hit: bool
    page_fault: bool
    pfn: int
    physical_address_hex: str
    translation_cycles: int


class VirtualMemoryResult(BaseModel):
    experiment_id: str | None = None
    total_translations: int
    tlb_hits: int
    tlb_misses: int
    tlb_hit_ratio: float
    tlb_miss_ratio: float = 0.0
    page_table_hits: int = 0
    page_faults: int
    page_fault_rate: float
    frame_evictions: int
    dirty_evictions: int
    avg_translation_cycles: float
    effective_access_time_cycles: float = 0.0
    total_vm_stall_cycles: int
    tlb_lookup_cycles: int = 0
    page_table_walk_cycles_total: int = 0
    storage_model_enabled: bool = False
    storage_io_mode: IOMode | None = None
    page_fault_storage_transfers: int = 0
    page_fault_storage_elapsed_cycles: int = 0
    page_fault_storage_cpu_busy_cycles: int = 0
    page_fault_storage_bus_contention_cycles: int = 0
    offset_bits: int = 12
    vpn_bits: int = 20
    tlb_snapshot: list[TLBEntrySnapshot] = Field(default_factory=list)
    page_table_snapshot: list[PageTableEntrySnapshot] = Field(default_factory=list)
    frame_table_snapshot: list[PhysicalFrameSnapshot] = Field(default_factory=list)
    translation_trace_sample: list[VMTranslationStep] = Field(default_factory=list)
    replacement_history: list[PageReplacementEvent] = Field(default_factory=list)
    timing_assumptions: dict[str, Any] = Field(default_factory=dict)


class VirtualMemoryComparisonResponse(BaseModel):
    workload_digest: str
    fifo: VirtualMemoryResult
    lru: VirtualMemoryResult


class MemoryPipelineRequest(BaseModel):
    workload: WorkloadConfig = Field(default_factory=WorkloadConfig)
    vm: VirtualMemoryConfig = Field(default_factory=VirtualMemoryConfig)
    cache: CacheConfig = Field(default_factory=CacheConfig)
    trace_limit: int = Field(default=60, ge=1, le=500)
    persist: bool = False
    experiment_name: str | None = Field(default=None, max_length=120)


class MemoryPipelineStep(BaseModel):
    step: int
    op: str
    virtual_address_hex: str
    physical_address_hex: str
    offset_hex: str
    tlb_hit: bool
    page_fault: bool
    l1_hit: bool
    l2_hit: bool
    ram_access: bool
    vm_cycles: int
    cache_cycles: int
    combined_cycles: int


class MemoryPipelineResult(BaseModel):
    experiment_id: str | None = None
    workload_digest: str
    virtual_memory: VirtualMemoryResult
    cache: CacheSimulationResult
    combined_emat_cycles: float
    combined_total_cycles: int
    offset_preserved_all: bool
    pipeline_sample: list[MemoryPipelineStep] = Field(default_factory=list)
    assumptions: dict[str, Any] = Field(default_factory=dict)


class FloatingPointFareRequest(BaseModel):
    distance_km: float = Field(default=1384.0, gt=0)
    base_rate_per_km: float = Field(default=2.15, gt=0)
    class_multiplier: float = Field(default=1.45, gt=0)
    surge_factor: float = Field(default=1.12, ge=1.0)
    convenience_fee: float = Field(default=35.40, ge=0)
    gst_rate: float = Field(default=0.05, ge=0, le=0.5)
    batch_bookings: int = Field(default=1000, ge=1, le=100_000)


class IEEE754Breakdown(BaseModel):
    value_decimal: str
    float32_value: float | None = None
    float32_repr: str = ""
    hex_repr: str
    binary_32bit: str
    sign_bit: str
    exponent_bits: str
    exponent_biased: int
    exponent_unbiased: int
    mantissa_bits: str
    classification: str = "normal"


class ArithmeticCalculateRequest(BaseModel):
    base_fare: Decimal = Field(default=Decimal("1245.50"), gt=Decimal("0"), le=Decimal("1000000"))
    gst_percent: Decimal = Field(default=Decimal("5.0"), ge=Decimal("0"), le=Decimal("100"))
    tatkal_percent: Decimal = Field(default=Decimal("30.0"), ge=Decimal("0"), le=Decimal("200"))
    cancellation_percent: Decimal = Field(default=Decimal("25.0"), ge=Decimal("0"), le=Decimal("100"))
    batch_bookings: int = Field(default=1000, ge=1, le=100_000)
    inspect_value: float | None = Field(default=None, description="Optional custom scalar to inspect in binary32")
    persist: bool = False
    experiment_name: str | None = Field(default=None, max_length=120)

    @model_validator(mode="after")
    def validate_finite_inputs(self) -> "ArithmeticCalculateRequest":
        for name in ("base_fare", "gst_percent", "tatkal_percent", "cancellation_percent"):
            val = getattr(self, name)
            if not val.is_finite():
                raise ValueError(f"{name} must be a finite number")
        return self


class FareComponentComparison(BaseModel):
    label: str
    exact_decimal: str
    float32_value: float | None = None
    float32_repr: str = ""
    abs_error: float | None = None
    relative_error_pct: float | None = None
    breakdown: IEEE754Breakdown


class ArithmeticCalculateResult(BaseModel):
    experiment_id: str | None = None
    demo_disclaimer: str = "Demonstration fare parameters only — not official Indian Railways tariffs."
    components: list[FareComponentComparison]
    total_payable_breakdown: IEEE754Breakdown
    total_payable_exact: str
    total_payable_float32: float | None = None
    total_payable_repr: str = ""
    total_payable_abs_error: float | None = None
    refund_exact: str
    refund_float32: float | None = None
    refund_repr: str = ""
    refund_abs_error: float | None = None
    batch_bookings: int
    batch_total_exact: str
    batch_total_float32: float | None = None
    batch_total_repr: str = ""
    batch_abs_error: float | None = None
    batch_relative_error_pct: float | None = None
    overflow_detected: bool = False
    underflow_detected: bool = False
    subnormal_detected: bool = False
    underflow_to_zero_detected: bool = False
    underflow_details: list[str] = Field(default_factory=list)
    custom_inspection: IEEE754Breakdown | None = None
    formula_steps: list[str] = Field(default_factory=list)


class IOSimulateRequest(BaseModel):
    mode: IOMode = IOMode.DMA_CYCLE_STEALING
    io: IOSimulationConfig = Field(default_factory=IOSimulationConfig)
    persist: bool = False
    experiment_name: str | None = Field(default=None, max_length=120)


class IOModeMetrics(BaseModel):
    experiment_id: str | None = None
    mode: IOMode
    label: str
    total_bytes: int
    word_count: int
    total_transfer_cycles: int
    cpu_busy_cycles: int
    interrupt_overhead_cycles: int
    dma_overhead_cycles: int
    bus_contention_cycles: int
    useful_cpu_cycles_available: int
    cpu_cycles_saved_vs_pio: int
    cpu_availability_pct: float
    relative_efficiency_vs_pio: float
    effective_throughput_mbps: float


class IOTransferSizePoint(BaseModel):
    transfer_size_bytes: int
    size_label: str
    pio_cpu_busy_cycles: int
    interrupt_cpu_busy_cycles: int
    dma_cycle_steal_cpu_busy_cycles: int
    dma_cycle_steal_bus_cycles: int
    dma_burst_cpu_busy_cycles: int


class IOComparisonResponse(BaseModel):
    experiment_id: str | None = None
    config: IOSimulationConfig
    methods: list[IOModeMetrics]
    size_scaling: list[IOTransferSizePoint]
    best_cpu_efficiency_mode: IOMode
    explanation: str
    timing_assumptions: dict[str, Any] = Field(default_factory=dict)


class FloatingPointBatchResult(BaseModel):
    single_fare_exact: str
    single_fare_float32: float
    single_fare_abs_error: float
    batch_bookings: int
    batch_total_exact: str
    batch_total_float32: float
    batch_abs_error: float
    batch_relative_error_pct: float
    breakdown: IEEE754Breakdown


class IOControllerRequest(BaseModel):
    workload: WorkloadConfig = Field(default_factory=WorkloadConfig)
    mode: IOMode = IOMode.DMA_CYCLE_STEALING
    bus_width_bytes: int = Field(default=4, ge=1, le=64)
    cpu_clock_mhz: float = Field(default=3000.0, gt=0)
    pio_poll_cycles_per_word: int = Field(default=12, ge=1)
    interrupt_overhead_cycles: int = Field(default=150, ge=10)
    dma_setup_cycles: int = Field(default=80, ge=5)
    dma_cycle_steal_cycles_per_word: int = Field(default=1, ge=1)


class IOControllerResult(BaseModel):
    mode: IOMode
    total_bytes: int
    total_transfers: int
    total_io_cycles: int
    cpu_stall_cycles: int
    cpu_overlap_cycles: int
    interrupt_count: int
    cycle_steal_events: int
    cpu_utilization_pct: float
    effective_throughput_mbps: float


class ParallelConfig(BaseModel):
    thread_count: Literal[1, 2, 4, 8] = 4
    base_cpi: float = Field(default=1.0, gt=0)
    coherence_penalty_cycles: int = Field(default=18, ge=0, le=500)
    critical_section_fraction: float = Field(default=0.10, ge=0.0, lt=1.0)
    sync_barrier_cycles_per_thread: int = Field(default=120, ge=0, le=50_000)
    cpu_clock_mhz: float = Field(default=3000.0, gt=0, le=20_000.0)


class ParallelRequest(BaseModel):
    workload: WorkloadConfig = Field(default_factory=WorkloadConfig)
    cache: CacheConfig = Field(default_factory=CacheConfig)
    parallel: ParallelConfig = Field(default_factory=ParallelConfig)
    persist: bool = False
    experiment_name: str | None = Field(default=None, max_length=120)


class CoreCacheStat(BaseModel):
    core_id: int
    memory_accesses: int
    instructions_executed: int
    l1_hits: int
    l1_misses: int
    l1_hit_ratio: float
    l1_evictions: int
    l1_write_backs: int
    coherence_invalidations: int
    coherence_dirty_writebacks: int = 0
    shared_l2_contention_cycles: int = 0
    core_execution_cycles: int


class ThreadScalePoint(BaseModel):
    threads: int
    total_cycles: int
    throughput_bookings_per_sec: float
    throughput_mops_per_sec: float
    modelled_speedup: float
    measured_speedup: float  # deprecated compatibility alias for modelled_speedup
    theoretical_amdahl_speedup: float
    modelled_efficiency_pct: float
    measured_efficiency_pct: float  # deprecated compatibility alias for modelled_efficiency_pct
    theoretical_efficiency_pct: float
    l1_hit_ratio: float
    l1_coherence_invalidations: int
    coherence_dirty_writebacks: int = 0
    shared_l2_hit_ratio: float
    amat_cycles: float


class ParallelResult(BaseModel):
    experiment_id: str | None = None
    workload_digest: str
    active_threads: int
    serial_fraction: float
    parallel_fraction: float
    total_bookings: int
    total_memory_accesses: int
    core_stats: list[CoreCacheStat]
    shared_l2_hits: int
    shared_l2_misses: int
    shared_l2_hit_ratio: float
    scaling_curve: list[ThreadScalePoint]
    assumptions: dict[str, Any] = Field(default_factory=dict)


class CPIComponentBreakdown(BaseModel):
    base_cpi: float
    cache_stall_cpi: float
    vm_stall_cpi: float
    io_stall_cpi: float
    coherence_stall_cpi: float
    effective_cpi: float


class UnifiedSimulationRequest(BaseModel):
    experiment_name: str = Field(default="RAILCORE Unified Server Run", min_length=1, max_length=120)
    workload: WorkloadConfig = Field(default_factory=WorkloadConfig)
    cache: CacheConfig = Field(default_factory=CacheConfig)
    vm: VirtualMemoryConfig = Field(default_factory=VirtualMemoryConfig)
    io_mode: IOMode = IOMode.DMA_CYCLE_STEALING
    parallel: ParallelConfig = Field(default_factory=ParallelConfig)
    persist: bool = True


class UnifiedCycleBreakdown(BaseModel):
    base_compute_cycles: int
    cache_stall_cycles: int
    vm_stall_cycles: int
    io_cpu_cycles: int
    coherence_stall_cycles: int


class UnifiedSimulationResult(BaseModel):
    experiment_id: str | None = None
    workload_digest: str
    total_bookings: int
    total_memory_accesses: int
    l1_hit_ratio: float
    l2_hit_ratio: float
    amat_cycles: float
    tlb_hit_ratio: float
    page_faults: int
    fare_precision_error: float | None = None
    io_selected_mode: IOMode
    io_best_mode: IOMode
    io_cpu_availability_pct: float
    io_elapsed_transfer_cycles: int
    parallel_threads: int
    parallel_speedup: float
    parallel_efficiency_pct: float
    cpi_breakdown: CPIComponentBreakdown
    cycle_breakdown: UnifiedCycleBreakdown
    total_cpu_cycles: int


class SimulationJobStatus(BaseModel):
    job_id: str
    status: Literal["queued", "running", "committing", "completed", "cancelled", "failed"]
    progress_pct: int
    stage: str
    experiment_id: str | None = None
    result: UnifiedSimulationResult | None = None
    error: str | None = None


class AnalyticsOverviewResponse(BaseModel):
    total_experiments: int
    completed_results: int
    avg_l1_hit_ratio: float | None = None
    avg_l2_hit_ratio: float | None = None
    avg_tlb_hit_ratio: float | None = None
    avg_amat_cycles: float | None = None
    avg_effective_cpi: float | None = None
    total_page_faults: int
    avg_io_cpu_utilization: float | None = None
    avg_parallel_speedup: float | None = None
    recent_experiments: list[dict[str, Any]] = Field(default_factory=list)


class AnalyticsSweepPoint(BaseModel):
    label: str
    primary_value: float
    secondary_value: float | None = None
    tertiary_value: float | None = None


class AnalyticsEightChartsResponse(BaseModel):
    workload_digest: str
    associativity_chart: list[AnalyticsSweepPoint]
    replacement_policy_chart: list[AnalyticsSweepPoint]
    block_size_chart: list[AnalyticsSweepPoint]
    capacity_chart: list[AnalyticsSweepPoint]
    tlb_size_chart: list[AnalyticsSweepPoint]
    physical_frames_chart: list[AnalyticsSweepPoint]
    io_modes_chart: list[AnalyticsSweepPoint]
    parallel_threads_chart: list[AnalyticsSweepPoint]


class ExperimentCompareRequest(BaseModel):
    experiment_ids: list[str] = Field(..., min_length=2, max_length=10)
