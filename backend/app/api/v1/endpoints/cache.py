from fastapi import APIRouter

from app.core.config import settings
from app.db.repository import ExperimentRepository
from app.schemas.coa import (
    CacheComparisonPoint,
    CacheComparisonRequest,
    CacheComparisonResponse,
    CacheSimulationRequest,
    CacheSimulationResult,
)
from app.schemas.common import ModuleType
from app.simulator.cache.simulator import CacheHierarchySimulator
from app.simulator.workload.generator import TicketingWorkloadGenerator

router = APIRouter(prefix="/cache", tags=["cache"])

_workload_gen = TicketingWorkloadGenerator()


@router.post("/simulate", response_model=CacheSimulationResult)
async def simulate_cache(payload: CacheSimulationRequest) -> CacheSimulationResult:
    """Run L1/L2/RAM cache hierarchy simulation on deterministic ticketing workload."""
    bundle = _workload_gen.generate_bundle(payload.workload)
    result = CacheHierarchySimulator(payload.cache).simulate(
        bundle.memory_ops,
        trace_limit=payload.trace_limit,
    )

    if not payload.persist:
        return result

    repo = ExperimentRepository(settings.sqlite_db_path)
    exp_name = (
        payload.experiment_name
        or f"Cache ({payload.cache.l1.mapping_policy.value}, {payload.cache.l1.replacement_policy.value}, seed={payload.workload.seed})"
    )
    exp = repo.create_experiment(
        name=exp_name,
        description=f"L1 {payload.cache.l1.size_kb}KB / L2 {payload.cache.l2.size_kb}KB cache simulation",
        module=ModuleType.CACHE,
        seed=payload.workload.seed,
        config=payload.model_dump(mode="json", exclude={"persist", "experiment_name"}),
        status="completed",
    )

    repo.save_result(
        experiment_id=exp.id,
        l1_hit_ratio=result.l1.hit_ratio,
        l2_hit_ratio=result.l2.hit_ratio,
        amat_cycles=result.amat_cycles,
        effective_cpi=result.estimated_cpi,
        total_cpu_cycles=result.total_execution_cycles,
        metrics=result.model_dump(mode="json", exclude={"trace_sample"}),
    )

    repo.save_hub_metrics(
        exp.id,
        [
            {
                "hub_code": h.hub_code,
                "corridor_id": None,
                "booking_count": h.booking_count,
                "memory_accesses": h.memory_accesses,
                "io_bytes": h.io_bytes,
                "avg_fare_inr": h.avg_fare_inr,
            }
            for h in bundle.response.summary.hub_stats
        ],
    )

    return result.model_copy(update={"experiment_id": exp.id})


@router.post("/compare", response_model=CacheComparisonResponse)
async def compare_cache_variants(payload: CacheComparisonRequest) -> CacheComparisonResponse:
    """Compare multiple cache configurations against the exact same deterministic trace."""
    bundle = _workload_gen.generate_bundle(payload.workload)
    points: list[CacheComparisonPoint] = []

    for variant in payload.variants:
        res = CacheHierarchySimulator(variant.cache).simulate(bundle.memory_ops, trace_limit=1)
        points.append(
            CacheComparisonPoint(
                label=variant.label,
                l1_hit_ratio=res.l1.hit_ratio,
                l2_hit_ratio=res.l2.hit_ratio,
                amat_cycles=res.amat_cycles,
                estimated_cpi=res.estimated_cpi,
                write_backs=res.l1.write_backs + res.l2.write_backs,
                evictions=res.l1.evictions + res.l2.evictions,
            )
        )

    return CacheComparisonResponse(
        workload_digest=bundle.response.summary.trace_digest,
        total_accesses=len(bundle.memory_ops),
        points=points,
    )
