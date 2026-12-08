from typing import Any
from pydantic import BaseModel, Field

from app.schemas.common import ModuleType


class ExperimentCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    module: ModuleType
    seed: int = Field(default=42, ge=0, le=2_147_483_647)
    config: dict[str, Any] = Field(default_factory=dict)


class ExperimentResultResponse(BaseModel):
    id: str
    experiment_id: str
    l1_hit_ratio: float | None = None
    l2_hit_ratio: float | None = None
    tlb_hit_ratio: float | None = None
    page_faults: int | None = None
    amat_cycles: float | None = None
    effective_cpi: float | None = None
    total_cpu_cycles: int | None = None
    fare_precision_error: float | None = None
    io_cpu_utilization: float | None = None
    parallel_speedup: float | None = None
    metrics: dict[str, Any]
    created_at: str


class HubMetricResponse(BaseModel):
    id: int
    experiment_id: str
    hub_code: str
    corridor_id: str | None = None
    booking_count: int
    memory_accesses: int
    io_bytes: int
    avg_fare_inr: float


class ExperimentResponse(BaseModel):
    id: str
    name: str
    description: str
    module: ModuleType
    seed: int
    config: dict[str, Any]
    status: str
    created_at: str
    updated_at: str


class ExperimentDetailResponse(ExperimentResponse):
    results: list[ExperimentResultResponse] = Field(default_factory=list)
    hub_metrics: list[HubMetricResponse] = Field(default_factory=list)


class ExperimentListResponse(BaseModel):
    total: int
    items: list[ExperimentResponse]
