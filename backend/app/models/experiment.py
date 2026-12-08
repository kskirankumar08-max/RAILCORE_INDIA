from dataclasses import dataclass
from typing import Any


@dataclass(slots=True)
class ExperimentRecord:
    id: str
    name: str
    description: str
    module: str
    seed: int
    config: dict[str, Any]
    status: str
    created_at: str
    updated_at: str


@dataclass(slots=True)
class ExperimentResultRecord:
    id: str
    experiment_id: str
    l1_hit_ratio: float | None
    l2_hit_ratio: float | None
    tlb_hit_ratio: float | None
    page_faults: int | None
    amat_cycles: float | None
    effective_cpi: float | None
    total_cpu_cycles: int | None
    fare_precision_error: float | None
    io_cpu_utilization: float | None
    parallel_speedup: float | None
    metrics: dict[str, Any]
    created_at: str


@dataclass(slots=True)
class HubMetricRecord:
    id: int
    experiment_id: str
    hub_code: str
    corridor_id: str | None
    booking_count: int
    memory_accesses: int
    io_bytes: int
    avg_fare_inr: float
