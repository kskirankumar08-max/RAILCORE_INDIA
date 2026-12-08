from fastapi import APIRouter, HTTPException, Query, Response, status

from app.core.config import settings
from app.db.repository import ExperimentRepository
from app.models.experiment import ExperimentRecord
from app.schemas.common import ModuleType
from app.schemas.experiment import (
    ExperimentCreate,
    ExperimentDetailResponse,
    ExperimentListResponse,
    ExperimentResponse,
    ExperimentResultResponse,
    HubMetricResponse,
)
from app.simulator.metrics.analytics import export_experiments_csv

router = APIRouter(prefix="/experiments", tags=["experiments"])


def _to_experiment_response(rec: ExperimentRecord) -> ExperimentResponse:
    return ExperimentResponse(
        id=rec.id,
        name=rec.name,
        description=rec.description,
        module=ModuleType(rec.module),
        seed=rec.seed,
        config=rec.config,
        status=rec.status,
        created_at=rec.created_at,
        updated_at=rec.updated_at,
    )


@router.post("", response_model=ExperimentResponse, status_code=status.HTTP_201_CREATED)
async def create_experiment(payload: ExperimentCreate) -> ExperimentResponse:
    """Create a new simulation experiment record in SQLite."""
    repo = ExperimentRepository(settings.sqlite_db_path)
    rec = repo.create_experiment(
        name=payload.name,
        description=payload.description,
        module=payload.module,
        seed=payload.seed,
        config=payload.config,
    )
    return _to_experiment_response(rec)


@router.get("", response_model=ExperimentListResponse)
async def list_experiments(
    limit: int = Query(default=25, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    module: ModuleType | None = Query(default=None),
) -> ExperimentListResponse:
    """List saved experiments ordered newest-first."""
    repo = ExperimentRepository(settings.sqlite_db_path)
    records, total = repo.list_experiments(limit=limit, offset=offset, module=module)
    return ExperimentListResponse(
        total=total,
        items=[_to_experiment_response(r) for r in records],
    )


@router.get("/export/csv")
async def export_all_experiments_csv() -> Response:
    """Export all saved SQLite experiments and latest metrics as CSV."""
    repo = ExperimentRepository(settings.sqlite_db_path)
    csv_text = export_experiments_csv(repo)
    return Response(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="railcore_experiments.csv"'},
    )


@router.get("/{experiment_id}/export")
async def export_single_experiment(
    experiment_id: str,
    format: str = Query(default="csv", pattern="^(csv|json)$"),
) -> Response:
    """Export a single experiment summary as CSV or JSON."""
    repo = ExperimentRepository(settings.sqlite_db_path)
    rec = repo.get_experiment(experiment_id)
    if rec is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Experiment not found")
    if format == "csv":
        csv_text = export_experiments_csv(repo, experiment_id=experiment_id)
        return Response(
            content=csv_text,
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="railcore_{experiment_id[:8]}.csv"'},
        )
    detail = await get_experiment(experiment_id)
    return Response(content=detail.model_dump_json(indent=2), media_type="application/json")


@router.get("/{experiment_id}", response_model=ExperimentDetailResponse)
async def get_experiment(experiment_id: str) -> ExperimentDetailResponse:
    """Retrieve a single experiment along with its simulation results and hub metrics."""
    repo = ExperimentRepository(settings.sqlite_db_path)
    rec = repo.get_experiment(experiment_id)
    if rec is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Experiment not found")

    results = repo.get_results_for_experiment(experiment_id)
    hub_metrics = repo.get_hub_metrics(experiment_id)

    base = _to_experiment_response(rec)
    return ExperimentDetailResponse(
        **base.model_dump(),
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
            for h in hub_metrics
        ],
    )


@router.delete("/{experiment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_experiment(experiment_id: str) -> Response:
    """Delete an experiment and cascade-remove its results and hub metrics."""
    repo = ExperimentRepository(settings.sqlite_db_path)
    deleted = repo.delete_experiment(experiment_id)
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Experiment not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
