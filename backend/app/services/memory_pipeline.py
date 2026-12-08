from app.schemas.coa import MemoryPipelineRequest, MemoryPipelineResult, MemoryPipelineStep
from app.simulator.cache.simulator import CacheHierarchySimulator
from app.simulator.virtual_memory.simulator import VirtualMemorySimulator
from app.simulator.workload.generator import TicketingWorkloadGenerator


def run_memory_pipeline(
    request: MemoryPipelineRequest,
    *,
    experiment_id: str | None = None,
) -> MemoryPipelineResult:
    """
    Execute integrated VA -> PA -> Cache pipeline:
    1. Generate deterministic virtual memory trace from ticketing workload.
    2. Translate VA -> PA via VirtualMemorySimulator (preserving page offset).
    3. Feed physical addresses into CacheHierarchySimulator (L1 -> L2 -> RAM).
    4. Combine translation & data-access cycles without double-counting RAM latency.
    """
    generator = TicketingWorkloadGenerator()
    bundle = generator.generate_bundle(request.workload)

    vm_outcome = VirtualMemorySimulator(request.vm).simulate(
        bundle.memory_ops,
        trace_limit=request.trace_limit,
    )

    cache_result = CacheHierarchySimulator(request.cache).simulate(
        bundle.memory_ops,
        physical_addresses=vm_outcome.physical_addresses,
        trace_limit=request.trace_limit,
    )

    total_ops = len(bundle.memory_ops)
    offset_bits = vm_outcome.result.offset_bits
    offset_mask = (1 << offset_bits) - 1

    pipeline_sample: list[MemoryPipelineStep] = []
    limit = min(request.trace_limit, len(vm_outcome.result.translation_trace_sample), len(cache_result.trace_sample))
    for i in range(limit):
        vm_step = vm_outcome.result.translation_trace_sample[i]
        c_step = cache_result.trace_sample[i]
        vaddr = bundle.memory_ops[i].virtual_address
        pipeline_sample.append(
            MemoryPipelineStep(
                step=vm_step.step,
                op=vm_step.op,
                virtual_address_hex=vm_step.virtual_address_hex,
                physical_address_hex=vm_step.physical_address_hex,
                offset_hex=f"0x{vaddr & offset_mask:03X}",
                tlb_hit=vm_step.tlb_hit,
                page_fault=vm_step.page_fault,
                l1_hit=c_step.l1_hit,
                l2_hit=c_step.l2_hit,
                ram_access=c_step.ram_access,
                vm_cycles=vm_step.translation_cycles,
                cache_cycles=c_step.access_cycles,
                combined_cycles=vm_step.translation_cycles + c_step.access_cycles,
            )
        )

    combined_total_cycles = vm_outcome.result.total_vm_stall_cycles + cache_result.total_stall_cycles
    combined_emat = (
        round(combined_total_cycles / total_ops, 4)
        if total_ops > 0
        else 0.0
    )

    return MemoryPipelineResult(
        experiment_id=experiment_id,
        workload_digest=bundle.response.summary.trace_digest,
        virtual_memory=vm_outcome.result,
        cache=cache_result,
        combined_emat_cycles=combined_emat,
        combined_total_cycles=combined_total_cycles,
        offset_preserved_all=vm_outcome.offset_preserved_all,
        pipeline_sample=pipeline_sample,
        assumptions={
            "translation_stage": (
                "VirtualMemorySimulator accounts for TLB lookup, page-table walk, and "
                + (
                    f"dynamic {request.vm.page_fault_io_mode.value} secondary-storage page-swap transfers via IOControllerSimulator."
                    if request.vm.use_io_storage_model
                    else "static page-fault disk swap penalties."
                )
            ),
            "cache_stage": "CacheHierarchySimulator receives translated physical addresses and accounts strictly for L1/L2/RAM data-access cycles.",
            "double_counting_prevention": "RAM latency is billed by Cache on L2 miss only; VM page fault latency represents secondary-storage swap transfer and excludes RAM cache access.",
        },
    )
