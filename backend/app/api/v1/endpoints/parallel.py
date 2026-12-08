from fastapi import APIRouter

from app.core.config import settings
from app.db.repository import ExperimentRepository
from app.schemas.coa import ParallelRequest, ParallelResult
from app.schemas.common import ModuleType
from app.simulator.parallel.simulator import ParallelProcessingSimulator

router = APIRouter(prefix="/parallel", tags=["parallel"])

_simulator = ParallelProcessingSimulator()


@router.post("/simulate", response_model=ParallelResult)
async def simulate_parallel_cores(payload: ParallelRequest) -> ParallelResult:
    """Evaluate 1, 2, 4, and 8 booking cores with private L1 and shared L2 caches."""
    result = _simulator.simulate(payload)
    if not payload.persist:
        return result

    repo = ExperimentRepository(settings.sqlite_db_path)
    exp_name = payload.experiment_name or f"Parallel {payload.parallel.thread_count}T ({payload.workload.pattern.value}, seed={payload.workload.seed})"
    exp = repo.create_experiment(
        name=exp_name,
        description=f"Multi-core simulation ({payload.parallel.thread_count} cores, private L1 + shared L2)",
        module=ModuleType.PARALLEL,
        seed=payload.workload.seed,
        config=payload.model_dump(mode="json", exclude={"persist", "experiment_name"}),
        status="completed",
    )

    active_pt = next(
        (pt for pt in result.scaling_curve if pt.threads == payload.parallel.thread_count),
        result.scaling_curve[0],
    )
    repo.save_result(
        experiment_id=exp.id,
        l1_hit_ratio=active_pt.l1_hit_ratio,
        l2_hit_ratio=active_pt.shared_l2_hit_ratio,
        amat_cycles=active_pt.amat_cycles,
        total_cpu_cycles=active_pt.total_cycles,
        parallel_speedup=active_pt.measured_speedup,
        metrics=result.model_dump(mode="json"),
    )
    return result.model_copy(update={"experiment_id": exp.id})
