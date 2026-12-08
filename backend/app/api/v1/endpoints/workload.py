from fastapi import APIRouter

from app.core.config import settings
from app.db.repository import ExperimentRepository
from app.schemas.common import ModuleType
from app.schemas.workload import (
    NetworkTopologyResponse,
    WorkloadConfig,
    WorkloadGenerateRequest,
    WorkloadTraceResponse,
)
from app.simulator.workload.generator import TicketingWorkloadGenerator
from app.simulator.workload.topology import get_network_topology

router = APIRouter(tags=["workload"])

_generator = TicketingWorkloadGenerator()


@router.get("/workload/topology", response_model=NetworkTopologyResponse)
async def get_topology() -> NetworkTopologyResponse:
    """Return connected Indian railway hubs, corridors, and passenger train profiles."""
    return get_network_topology()


@router.get("/network", response_model=NetworkTopologyResponse)
async def get_network() -> NetworkTopologyResponse:
    """Master Spec alias for the 20-hub, 6-corridor Indian railway simulation topology."""
    return get_network_topology()


def _generate_and_maybe_persist(payload: WorkloadGenerateRequest) -> WorkloadTraceResponse:
    config = WorkloadConfig.model_validate(payload.model_dump(exclude={"persist", "experiment_name"}))
    bundle = _generator.generate_bundle(config)

    if not payload.persist:
        return bundle.response

    repo = ExperimentRepository(settings.sqlite_db_path)
    exp_name = payload.experiment_name or f"Workload ({config.pattern.value}, seed={config.seed})"
    exp = repo.create_experiment(
        name=exp_name,
        description=f"Deterministic synthetic booking workload ({config.booking_count} bookings)",
        module=ModuleType.WORKLOAD,
        seed=config.seed,
        config=config.model_dump(mode="json"),
        status="completed",
    )

    repo.save_result(
        experiment_id=exp.id,
        metrics={
            "summary": bundle.response.summary.model_dump(mode="json"),
        },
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

    return bundle.response.model_copy(update={"experiment_id": exp.id})


@router.post("/workload/generate", response_model=WorkloadTraceResponse)
async def generate_workload(payload: WorkloadGenerateRequest) -> WorkloadTraceResponse:
    """Generate a deterministic Indian Rail ticketing trace and optionally persist it."""
    return _generate_and_maybe_persist(payload)


@router.post("/workloads/generate", response_model=WorkloadTraceResponse)
async def generate_workload_plural(payload: WorkloadGenerateRequest) -> WorkloadTraceResponse:
    """Master Spec alias (/api/v1/workloads/generate)."""
    return _generate_and_maybe_persist(payload)
