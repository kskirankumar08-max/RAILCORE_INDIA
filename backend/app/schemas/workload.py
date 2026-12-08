import math
from pydantic import BaseModel, Field, model_validator

from app.schemas.common import MemoryOperation, WorkloadPattern

MAX_ADDR_32BIT = 0xFFFF_FFFF


class HubNode(BaseModel):
    code: str
    name: str
    city: str
    zone: str
    latitude: float
    longitude: float
    svg_x: float
    svg_y: float
    tier: str = Field(description="Hub traffic tier used purely for synthetic workload weighting")
    weight: float = Field(gt=0)


class CorridorEdge(BaseModel):
    id: str
    source: str
    target: str
    distance_km: int = Field(gt=0)
    corridor_name: str
    corridor_group: str = "trunk"
    color: str = "#3978F6"


class TrainServiceProfile(BaseModel):
    train_number: str
    name: str
    category: str
    origin: str
    destination: str
    corridor_id: str
    distance_km: int = Field(gt=0)
    base_rate_per_km: float = Field(gt=0)


class NetworkTopologyResponse(BaseModel):
    hubs: list[HubNode]
    corridors: list[CorridorEdge]
    trains: list[TrainServiceProfile]


class WorkloadConfig(BaseModel):
    seed: int = Field(default=42, ge=0, le=2_147_483_647)
    booking_count: int = Field(default=100, ge=1, le=50_000)
    pattern: WorkloadPattern = WorkloadPattern.MIXED
    hub_filter: list[str] | None = Field(default=None, description="Optional list of hub codes to restrict workload")
    base_virtual_address: int = Field(default=0x1000_0000, ge=0, le=MAX_ADDR_32BIT)
    working_set_pages: int = Field(default=64, ge=4, le=4096)
    page_size_bytes: int = Field(default=4096, ge=256, le=65536)
    thread_count: int = Field(default=4, ge=1, le=8)
    preview_limit: int = Field(default=50, ge=1, le=500)
    train_count: int = Field(default=2000, ge=10, le=20_000)
    hot_train_fraction: float = Field(default=0.10, gt=0.0, lt=1.0)
    hot_request_share: float = Field(default=0.719, gt=0.0, lt=1.0)
    target_memory_accesses: int | None = Field(default=None, ge=100, le=500_000)
    arrival_rate_rps: float | None = Field(
        default=None,
        gt=0.0,
        le=1_000_000.0,
        description="Optional offered booking arrival rate in requests per simulated second.",
    )

    @model_validator(mode="after")
    def validate_address_and_rate_bounds(self) -> "WorkloadConfig":
        if self.arrival_rate_rps is not None and not math.isfinite(self.arrival_rate_rps):
            raise ValueError("arrival_rate_rps must be a finite positive number")
        max_vaddr = self.base_virtual_address + self.working_set_pages * self.page_size_bytes - 1
        if max_vaddr > MAX_ADDR_32BIT:
            raise ValueError(
                f"Working set exceeds 32-bit virtual address space: max address 0x{max_vaddr:X} > 0xFFFFFFFF"
            )
        return self


class WorkloadGenerateRequest(WorkloadConfig):
    persist: bool = False
    experiment_name: str | None = Field(default=None, max_length=120)


class BookingEvent(BaseModel):
    booking_id: str
    sequence_no: int
    thread_id: int
    hub_code: str
    corridor_id: str
    train_number: str
    train_name: str
    coach_class: str
    distance_km: int
    passenger_count: int
    surge_factor: float
    fare_input_base: float
    io_bytes: int
    access_count: int
    arrival_time_seconds: float | None = None


class MemoryAccessOp(BaseModel):
    step: int
    thread_id: int
    booking_id: str
    hub_code: str
    op: MemoryOperation
    virtual_address: int
    virtual_address_hex: str
    size_bytes: int
    region: str

    @model_validator(mode="after")
    def validate_virtual_address_32bit(self) -> "MemoryAccessOp":
        if self.virtual_address < 0 or self.virtual_address > MAX_ADDR_32BIT:
            raise ValueError(
                f"virtual_address 0x{self.virtual_address:X} must be within [0x00000000, 0xFFFFFFFF]"
            )
        return self


class FareInput(BaseModel):
    booking_id: str
    distance_km: int
    base_rate_per_km: float
    class_multiplier: float
    surge_factor: float
    convenience_fee: float
    gst_rate: float


class IOTransferRequest(BaseModel):
    booking_id: str
    operation: str
    bytes_count: int
    blocks_count: int


class HubWorkloadStat(BaseModel):
    hub_code: str
    hub_name: str
    booking_count: int
    memory_accesses: int
    io_bytes: int
    avg_fare_inr: float


class WorkloadSummary(BaseModel):
    seed: int
    pattern: WorkloadPattern
    booking_count: int
    total_memory_accesses: int
    read_count: int
    write_count: int
    unique_pages_touched: int
    unique_cache_lines_touched: int
    total_io_bytes: int
    trace_digest: str
    hub_stats: list[HubWorkloadStat]
    train_count: int = 2000
    hot_train_count: int = 200
    hot_train_share_actual: float = 0.0
    operation_counts: dict[str, int] = Field(default_factory=dict)
    offered_arrival_rate_rps: float | None = None
    simulated_arrival_window_seconds: float | None = None


class WorkloadTraceResponse(BaseModel):
    experiment_id: str | None = None
    config: WorkloadConfig
    summary: WorkloadSummary
    bookings_preview: list[BookingEvent]
    memory_trace_preview: list[MemoryAccessOp]
    fare_inputs_preview: list[FareInput]
    io_requests_preview: list[IOTransferRequest]
