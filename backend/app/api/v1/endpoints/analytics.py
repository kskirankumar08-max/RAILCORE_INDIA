from fastapi import APIRouter, HTTPException, Query, status

from app.core.config import settings
from app.db.repository import ExperimentRepository
from app.schemas.coa import (
    AnalyticsEightChartsResponse,
    AnalyticsOverviewResponse,
    ExperimentCompareRequest,
    SimulationJobStatus,
    UnifiedSimulationRequest,
    UnifiedSimulationResult,
)
from app.schemas.experiment import (
    ExperimentDetailResponse,
    ExperimentListResponse,
    ExperimentResponse,
    ExperimentResultResponse,
    HubMetricResponse,
)
from app.schemas.common import ModuleType
from app.schemas.workload import WorkloadConfig
from app.services.simulation_runner import job_manager, run_unified_simulation
from app.simulator.metrics.analytics import (
    build_analytics_overview,
    build_eight_comparison_charts,
)

router = APIRouter(tags=["analytics-and-simulations"])


@router.post("/simulations/run", response_model=UnifiedSimulationResult)
async def run_unified(payload: UnifiedSimulationRequest) -> UnifiedSimulationResult:
    """Execute a complete 6-module simulation and optionally persist results to SQLite."""
    return run_unified_simulation(payload)


@router.post("/simulations/jobs", response_model=SimulationJobStatus, status_code=status.HTTP_202_ACCEPTED)
async def submit_simulation_job(payload: UnifiedSimulationRequest) -> SimulationJobStatus:
    """Launch a unified 6-module simulation asynchronously in a background thread."""
    return await job_manager.submit(payload)


@router.get("/simulations/jobs/{job_id}", response_model=SimulationJobStatus)
async def get_simulation_job(job_id: str) -> SimulationJobStatus:
    """Poll status and progress of an async simulation job."""
    job = job_manager.get(job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Simulation job not found")
    return job


@router.post("/simulations/jobs/{job_id}/cancel", response_model=SimulationJobStatus)
async def cancel_simulation_job(job_id: str) -> SimulationJobStatus:
    """Cancel a queued or running background simulation job."""
    job = job_manager.cancel(job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Simulation job not found")
    return job


@router.get("/simulations", response_model=ExperimentListResponse)
async def list_simulations(
    limit: int = Query(default=25, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> ExperimentListResponse:
    """Master Spec alias listing persisted simulation experiments."""
    repo = ExperimentRepository(settings.sqlite_db_path)
    records, total = repo.list_experiments(limit=limit, offset=offset)
    return ExperimentListResponse(
        total=total,
        items=[
            ExperimentResponse(
                id=r.id,
                name=r.name,
                description=r.description,
                module=ModuleType(r.module),
                seed=r.seed,
                config=r.config,
                status=r.status,
                created_at=r.created_at,
                updated_at=r.updated_at,
            )
            for r in records
        ],
    )


@router.post("/simulations/compare")
async def compare_saved_simulations(payload: ExperimentCompareRequest) -> dict:
    """Compare two or more saved SQLite experiments side-by-side."""
    repo = ExperimentRepository(settings.sqlite_db_path)
    items: list[ExperimentDetailResponse] = []
    for exp_id in payload.experiment_ids:
        rec = repo.get_experiment(exp_id)
        if rec is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Experiment {exp_id} not found")
        results = repo.get_results_for_experiment(exp_id)
        hubs = repo.get_hub_metrics(exp_id)
        items.append(
            ExperimentDetailResponse(
                id=rec.id,
                name=rec.name,
                description=rec.description,
                module=ModuleType(rec.module),
                seed=rec.seed,
                config=rec.config,
                status=rec.status,
                created_at=rec.created_at,
                updated_at=rec.updated_at,
                results=[
                    ExperimentResultResponse(
                        id=r.id,
                        experiment_id=r.experiment_id,
                        l1_hit_ratio=r.l1_hit_ratio,
                        l2_hit_ratio=r.l2_hit_ratio,
                        tlb_hit_ratio=r.tlb_hit_ratio,
                        page_faults=r.page_faults,
                        amat_cycles=r.amat_cycles,
                        effective_cpi=r.effective_cpi,
                        total_cpu_cycles=r.total_cpu_cycles,
                        fare_precision_error=r.fare_precision_error,
                        io_cpu_utilization=r.io_cpu_utilization,
                        parallel_speedup=r.parallel_speedup,
                        metrics=r.metrics,
                        created_at=r.created_at,
                    )
                    for r in results
                ],
                hub_metrics=[
                    HubMetricResponse(
                        id=h.id,
                        experiment_id=h.experiment_id,
                        hub_code=h.hub_code,
                        corridor_id=h.corridor_id,
                        booking_count=h.booking_count,
                        memory_accesses=h.memory_accesses,
                        io_bytes=h.io_bytes,
                        avg_fare_inr=h.avg_fare_inr,
                    )
                    for h in hubs
                ],
            )
        )
    return {"count": len(items), "items": items}


@router.get("/simulations/{experiment_id}", response_model=ExperimentDetailResponse)
async def get_simulation_detail(experiment_id: str) -> ExperimentDetailResponse:
    """Master Spec alias retrieving a single saved experiment."""
    cmp_res = await compare_saved_simulations(ExperimentCompareRequest(experiment_ids=[experiment_id, experiment_id]))
    return cmp_res["items"][0]


@router.get("/analytics/overview", response_model=AnalyticsOverviewResponse)
async def get_analytics_overview() -> AnalyticsOverviewResponse:
    """Aggregate analytics strictly from persisted SQLite experiments."""
    repo = ExperimentRepository(settings.sqlite_db_path)
    return build_analytics_overview(repo)


@router.post("/analytics/sweeps", response_model=AnalyticsEightChartsResponse)
async def run_analytics_sweeps(payload: WorkloadConfig) -> AnalyticsEightChartsResponse:
    """Compute all 8 COA comparative chart datasets from real Python simulators."""
    return build_eight_comparison_charts(payload)
