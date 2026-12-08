from fastapi import APIRouter

from app.core.config import settings
from app.db.repository import ExperimentRepository
from app.schemas.coa import IOComparisonResponse, IOModeMetrics, IOSimulateRequest
from app.schemas.common import ModuleType
from app.simulator.io_controller.simulator import IOControllerSimulator

router = APIRouter(prefix="/io", tags=["io-controller"])


@router.post("/simulate", response_model=IOModeMetrics)
async def simulate_single_io_mode(payload: IOSimulateRequest) -> IOModeMetrics:
    """Simulate a single I/O transfer method and optionally persist the requested mode."""
    metrics = IOControllerSimulator(payload.io).simulate_mode(payload.mode)
    if not payload.persist:
        return metrics

    repo = ExperimentRepository(settings.sqlite_db_path)
    exp_name = payload.experiment_name or f"I/O {metrics.label} ({payload.io.transfer_size_bytes} B)"
    exp = repo.create_experiment(
        name=exp_name,
        description=f"Single I/O simulation for {payload.mode.value}",
        module=ModuleType.IO_CONTROLLER,
        seed=0,
        config=payload.model_dump(mode="json", exclude={"persist", "experiment_name"}),
        status="completed",
    )
    repo.save_result(
        experiment_id=exp.id,
        io_cpu_utilization=metrics.cpu_availability_pct,
        total_cpu_cycles=metrics.total_transfer_cycles,
        metrics={
            "selected_mode": payload.mode.value,
            "result": metrics.model_dump(mode="json"),
        },
    )
    return metrics.model_copy(update={"experiment_id": exp.id})


@router.post("/compare", response_model=IOComparisonResponse)
async def compare_io_methods(payload: IOSimulateRequest) -> IOComparisonResponse:
    """Compare PIO, Interrupt-Driven I/O, Cycle-Stealing DMA, and Burst DMA."""
    comparison = IOControllerSimulator(payload.io).compare_all()
    if not payload.persist:
        return comparison

    repo = ExperimentRepository(settings.sqlite_db_path)
    exp_name = payload.experiment_name or f"I/O Comparison ({payload.io.transfer_size_bytes} B)"
    exp = repo.create_experiment(
        name=exp_name,
        description="Programmed I/O vs Interrupt-Driven I/O vs DMA comparison",
        module=ModuleType.IO_CONTROLLER,
        seed=0,
        config=payload.model_dump(mode="json", exclude={"persist", "experiment_name"}),
        status="completed",
    )

    best_metrics = next(
        (m for m in comparison.methods if m.mode == comparison.best_cpu_efficiency_mode),
        comparison.methods[0],
    )
    repo.save_result(
        experiment_id=exp.id,
        io_cpu_utilization=best_metrics.cpu_availability_pct,
        total_cpu_cycles=best_metrics.total_transfer_cycles,
        metrics=comparison.model_dump(mode="json"),
    )
    return comparison.model_copy(update={"experiment_id": exp.id})
