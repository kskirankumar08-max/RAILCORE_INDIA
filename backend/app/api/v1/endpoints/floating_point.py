from fastapi import APIRouter, Query

from app.core.config import settings
from app.db.repository import ExperimentRepository
from app.schemas.coa import (
    ArithmeticCalculateRequest,
    ArithmeticCalculateResult,
    IEEE754Breakdown,
)
from app.schemas.common import ModuleType
from app.simulator.floating_point.simulator import IEEE754FareSimulator, inspect_float32

router = APIRouter(tags=["floating-point"])

_simulator = IEEE754FareSimulator()


def _evaluate_and_maybe_persist(payload: ArithmeticCalculateRequest) -> ArithmeticCalculateResult:
    result = _simulator.evaluate(payload)
    if not payload.persist:
        return result

    repo = ExperimentRepository(settings.sqlite_db_path)
    exp_name = payload.experiment_name or f"IEEE 754 Fare (₹{payload.base_fare:.2f}, batch={payload.batch_bookings})"
    exp = repo.create_experiment(
        name=exp_name,
        description="Single-precision IEEE 754 fare calculation and precision error analysis",
        module=ModuleType.FLOATING_POINT,
        seed=0,
        config=payload.model_dump(mode="json", exclude={"persist", "experiment_name"}),
        status="completed",
    )
    repo.save_result(
        experiment_id=exp.id,
        fare_precision_error=result.batch_abs_error,
        metrics=result.model_dump(mode="json"),
    )
    return result.model_copy(update={"experiment_id": exp.id})


@router.post("/arithmetic/calculate", response_model=ArithmeticCalculateResult)
async def calculate_ieee754_fare(payload: ArithmeticCalculateRequest) -> ArithmeticCalculateResult:
    """Evaluate railway fare calculations in binary32 vs exact Decimal reference."""
    return _evaluate_and_maybe_persist(payload)


@router.post("/floating-point/simulate", response_model=ArithmeticCalculateResult)
async def simulate_floating_point_alias(payload: ArithmeticCalculateRequest) -> ArithmeticCalculateResult:
    """Alias route for IEEE 754 fare arithmetic simulation."""
    return _evaluate_and_maybe_persist(payload)


@router.get("/arithmetic/inspect", response_model=IEEE754Breakdown)
async def inspect_scalar_binary32(value: float = Query(...)) -> IEEE754Breakdown:
    """Inspect any scalar number in IEEE 754 32-bit binary representation."""
    return inspect_float32(value)
