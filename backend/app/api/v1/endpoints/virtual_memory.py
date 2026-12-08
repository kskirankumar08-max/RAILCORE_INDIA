from fastapi import APIRouter

from app.core.config import settings
from app.db.repository import ExperimentRepository
from app.schemas.coa import (
    MemoryPipelineRequest,
    MemoryPipelineResult,
    VirtualMemoryComparisonResponse,
    VirtualMemoryRequest,
    VirtualMemoryResult,
)
from app.schemas.common import ModuleType, PageReplacementPolicy
from app.services.memory_pipeline import run_memory_pipeline
from app.simulator.virtual_memory.simulator import VirtualMemorySimulator
from app.simulator.workload.generator import TicketingWorkloadGenerator

router = APIRouter(tags=["virtual-memory"])

_workload_gen = TicketingWorkloadGenerator()


def _run_vm(payload: VirtualMemoryRequest) -> VirtualMemoryResult:
    bundle = _workload_gen.generate_bundle(payload.workload)
    outcome = VirtualMemorySimulator(payload.vm).simulate(
        bundle.memory_ops,
        trace_limit=payload.trace_limit,
    )
    if not payload.persist:
        return outcome.result

    repo = ExperimentRepository(settings.sqlite_db_path)
    exp_name = (
        payload.experiment_name
        or f"VirtualMemory ({payload.vm.replacement_policy.value.upper()}, frames={payload.vm.physical_frames}, seed={payload.workload.seed})"
    )
    exp = repo.create_experiment(
        name=exp_name,
        description=f"Paged VM simulation ({payload.vm.physical_frames} frames, {payload.vm.tlb_entries} TLB entries)",
        module=ModuleType.VIRTUAL_MEMORY,
        seed=payload.workload.seed,
        config=payload.model_dump(mode="json", exclude={"persist", "experiment_name"}),
        status="completed",
    )

    repo.save_result(
        experiment_id=exp.id,
        tlb_hit_ratio=outcome.result.tlb_hit_ratio,
        page_faults=outcome.result.page_faults,
        amat_cycles=outcome.result.avg_translation_cycles,
        total_cpu_cycles=outcome.result.total_vm_stall_cycles,
        metrics=outcome.result.model_dump(
            mode="json",
            exclude={"translation_trace_sample", "page_table_snapshot", "frame_table_snapshot"},
        ),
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

    return outcome.result.model_copy(update={"experiment_id": exp.id})


@router.post("/virtual-memory/simulate", response_model=VirtualMemoryResult)
async def simulate_virtual_memory(payload: VirtualMemoryRequest) -> VirtualMemoryResult:
    """Run paged Virtual Memory and TLB simulation on deterministic ticketing trace."""
    return _run_vm(payload)


@router.post("/memory/simulate", response_model=VirtualMemoryResult)
async def simulate_memory_alias(payload: VirtualMemoryRequest) -> VirtualMemoryResult:
    """Alias route matching Master Spec Part 17 (/api/v1/memory/simulate)."""
    return _run_vm(payload)


@router.post("/virtual-memory/compare", response_model=VirtualMemoryComparisonResponse)
async def compare_page_replacement(payload: VirtualMemoryRequest) -> VirtualMemoryComparisonResponse:
    """Compare FIFO vs LRU page replacement on the identical workload trace."""
    bundle = _workload_gen.generate_bundle(payload.workload)
    fifo_cfg = payload.vm.model_copy(update={"replacement_policy": PageReplacementPolicy.FIFO})
    lru_cfg = payload.vm.model_copy(update={"replacement_policy": PageReplacementPolicy.LRU})

    fifo_res = VirtualMemorySimulator(fifo_cfg).simulate(bundle.memory_ops, trace_limit=payload.trace_limit).result
    lru_res = VirtualMemorySimulator(lru_cfg).simulate(bundle.memory_ops, trace_limit=payload.trace_limit).result

    return VirtualMemoryComparisonResponse(
        workload_digest=bundle.response.summary.trace_digest,
        fifo=fifo_res,
        lru=lru_res,
    )


@router.post("/memory-pipeline/simulate", response_model=MemoryPipelineResult)
async def simulate_va_pa_cache_pipeline(payload: MemoryPipelineRequest) -> MemoryPipelineResult:
    """Run integrated VA -> PA -> Cache pipeline without double-counting RAM penalty."""
    result = run_memory_pipeline(payload)
    if not payload.persist:
        return result

    repo = ExperimentRepository(settings.sqlite_db_path)
    exp_name = (
        payload.experiment_name
        or f"VA->PA->Cache ({payload.vm.replacement_policy.value.upper()} + {payload.cache.l1.mapping_policy.value})"
    )
    exp = repo.create_experiment(
        name=exp_name,
        description="Integrated Virtual Memory + Cache Hierarchy simulation",
        module=ModuleType.UNIFIED,
        seed=payload.workload.seed,
        config=payload.model_dump(mode="json", exclude={"persist", "experiment_name"}),
        status="completed",
    )

    repo.save_result(
        experiment_id=exp.id,
        l1_hit_ratio=result.cache.l1.hit_ratio,
        l2_hit_ratio=result.cache.l2.hit_ratio,
        tlb_hit_ratio=result.virtual_memory.tlb_hit_ratio,
        page_faults=result.virtual_memory.page_faults,
        amat_cycles=result.combined_emat_cycles,
        effective_cpi=result.cache.estimated_cpi,
        total_cpu_cycles=result.combined_total_cycles,
        metrics={
            "workload_digest": result.workload_digest,
            "combined_emat_cycles": result.combined_emat_cycles,
            "offset_preserved_all": result.offset_preserved_all,
            "cache_amat_cycles": result.cache.amat_cycles,
            "vm_avg_translation_cycles": result.virtual_memory.avg_translation_cycles,
        },
    )

    return result.model_copy(update={"experiment_id": exp.id})
