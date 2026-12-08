from typing import Any
from fastapi import APIRouter

from app.core.config import settings
from app.db.database import check_db_health
from app.schemas.coa import (
    ArithmeticCalculateRequest,
    CacheConfig,
    IOSimulationConfig,
    ParallelConfig,
    VirtualMemoryConfig,
)
from app.schemas.common import HealthResponse, MetaResponse, ModuleDescriptor
from app.schemas.workload import WorkloadConfig

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    """Return service and SQLite database health status."""
    db_ok = check_db_health(settings.sqlite_db_path)
    return HealthResponse(
        status="ok" if db_ok else "degraded",
        service="railcore-india-backend",
        version=settings.app_version,
        db_status="ok" if db_ok else "unavailable",
        db_path=settings.sqlite_db_path,
    )


@router.get("/meta", response_model=MetaResponse)
async def get_platform_meta() -> MetaResponse:
    """Return RAILCORE INDIA COA project metadata and honest module completion status."""
    return MetaResponse(
        project="RAILCORE INDIA",
        title="Simulation and Evaluation of Cache-Memory Hierarchy and Interfacing for Indian Rail Ticketing Servers",
        version=settings.app_version,
        current_phase=6,
        modules=[
            ModuleDescriptor(
                id="cache",
                name="Cache Memory Hierarchy",
                phase=2,
                implemented=True,
                summary="L1, L2, RAM, Direct/Set/Fully-Associative mapping, FIFO/LRU/Random, Write-Through/Write-Back, AMAT.",
            ),
            ModuleDescriptor(
                id="virtual_memory",
                name="Virtual Memory",
                phase=2,
                implemented=True,
                summary="Paging, Page Tables, TLB, Page Faults, FIFO and LRU page replacement, VA->PA->Cache pipeline.",
            ),
            ModuleDescriptor(
                id="floating_point",
                name="IEEE 754 Arithmetic",
                phase=3,
                implemented=True,
                summary="Single-precision float32 bit breakdown, railway fare calculations, and precision error analysis.",
            ),
            ModuleDescriptor(
                id="io_controller",
                name="I/O Interfacing",
                phase=3,
                implemented=True,
                summary="Programmed I/O, Interrupt-Driven I/O, DMA (Burst & Cycle Stealing).",
            ),
            ModuleDescriptor(
                id="parallel",
                name="Parallel Processing",
                phase=4,
                implemented=True,
                summary="1, 2, 4, and 8 booking threads with private L1 caches, shared L2 cache, throughput and speedup.",
            ),
            ModuleDescriptor(
                id="metrics",
                name="Performance Analytics",
                phase=4,
                implemented=True,
                summary="Hit/miss ratios, AMAT, effective CPI, TLB stats, page faults, CPU cycles and comparative graphs.",
            ),
        ],
    )


@router.get("/config/defaults")
async def get_default_configuration() -> dict[str, Any]:
    """Return COA simulation default configuration aligned with Master Specification Parts 12, 13, and 15."""
    return {
        "address_width_bits": 32,
        "workload": WorkloadConfig().model_dump(mode="json"),
        "cache": CacheConfig().model_dump(mode="json"),
        "vm": VirtualMemoryConfig().model_dump(mode="json"),
        "floating_point": {
            "base_fare": 1245.50,
            "gst_percent": 5.0,
            "tatkal_percent": 30.0,
            "cancellation_percent": 25.0,
            "batch_bookings": 1000,
        },
        "io": IOSimulationConfig().model_dump(mode="json"),
        "parallel": ParallelConfig().model_dump(mode="json"),
        "report_reference_assumptions": {
            "l2_latency_formula": "8 + B/16 cycles",
            "ram_latency_formula": "80 + B/4 cycles",
            "amat_formula": "HitTime(L1) + MissRate(L1) * (HitTime(L2) + MissRate(L2) * MissPenalty(L2))",
            "cpi_formula": "BaseCPI + (MemAccessesPerInst) * (AMAT - HitTime(L1))",
            "io_defaults": "4 KB block, 4 B word, 100 cycles/word device rate, 44 cycles/word ISR, 300 cycles DMA setup+completion, 1 cycle/word bus stealing",
        },
    }
