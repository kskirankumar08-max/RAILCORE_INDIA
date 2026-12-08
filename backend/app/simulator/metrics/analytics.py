import csv
import io
from typing import Any

from app.db.repository import ExperimentRepository
from app.schemas.coa import (
    AnalyticsEightChartsResponse,
    AnalyticsOverviewResponse,
    AnalyticsSweepPoint,
    CacheConfig,
    CacheLevelConfig,
    IOSimulationConfig,
    ParallelConfig,
    ParallelRequest,
    VirtualMemoryConfig,
)
from app.schemas.common import MappingPolicy, ReplacementPolicy
from app.schemas.workload import WorkloadConfig
from app.simulator.cache.simulator import CacheHierarchySimulator
from app.simulator.io_controller.simulator import IOControllerSimulator
from app.simulator.parallel.simulator import ParallelProcessingSimulator
from app.simulator.virtual_memory.simulator import VirtualMemorySimulator
from app.simulator.workload.generator import TicketingWorkloadGenerator


def _avg(values: list[float]) -> float | None:
    return round(sum(values) / len(values), 4) if values else None


def build_analytics_overview(repo: ExperimentRepository) -> AnalyticsOverviewResponse:
    """Aggregate real metrics from persisted SQLite experiments without fabricating defaults."""
    experiments, total_experiments = repo.list_experiments(limit=100, offset=0)

    l1_ratios: list[float] = []
    l2_ratios: list[float] = []
    tlb_ratios: list[float] = []
    amats: list[float] = []
    cpis: list[float] = []
    io_utils: list[float] = []
    speedups: list[float] = []
    total_page_faults = 0
    completed_results = 0
    recent: list[dict[str, Any]] = []

    for exp in experiments:
        results = repo.get_results_for_experiment(exp.id)
        latest = results[0] if results else None
        if latest is not None:
            completed_results += 1
            if latest.l1_hit_ratio is not None:
                l1_ratios.append(latest.l1_hit_ratio)
            if latest.l2_hit_ratio is not None:
                l2_ratios.append(latest.l2_hit_ratio)
            if latest.tlb_hit_ratio is not None:
                tlb_ratios.append(latest.tlb_hit_ratio)
            if latest.amat_cycles is not None:
                amats.append(latest.amat_cycles)
            if latest.effective_cpi is not None:
                cpis.append(latest.effective_cpi)
            if latest.page_faults is not None:
                total_page_faults += latest.page_faults
            if latest.io_cpu_utilization is not None:
                io_utils.append(latest.io_cpu_utilization)
            if latest.parallel_speedup is not None:
                speedups.append(latest.parallel_speedup)

        recent.append(
            {
                "id": exp.id,
                "name": exp.name,
                "module": exp.module,
                "seed": exp.seed,
                "created_at": exp.created_at,
                "l1_hit_ratio": latest.l1_hit_ratio if latest else None,
                "tlb_hit_ratio": latest.tlb_hit_ratio if latest else None,
                "amat_cycles": latest.amat_cycles if latest else None,
                "effective_cpi": latest.effective_cpi if latest else None,
                "parallel_speedup": latest.parallel_speedup if latest else None,
            }
        )

    return AnalyticsOverviewResponse(
        total_experiments=total_experiments,
        completed_results=completed_results,
        avg_l1_hit_ratio=_avg(l1_ratios),
        avg_l2_hit_ratio=_avg(l2_ratios),
        avg_tlb_hit_ratio=_avg(tlb_ratios),
        avg_amat_cycles=_avg(amats),
        avg_effective_cpi=_avg(cpis),
        total_page_faults=total_page_faults,
        avg_io_cpu_utilization=_avg(io_utils),
        avg_parallel_speedup=_avg(speedups),
        recent_experiments=recent[:20],
    )


def build_eight_comparison_charts(workload: WorkloadConfig) -> AnalyticsEightChartsResponse:
    """Compute all 8 Master Specification comparison charts from real Python simulators."""
    bundle = TicketingWorkloadGenerator().generate_bundle(workload)
    trace = bundle.memory_ops
    digest = bundle.response.summary.trace_digest
    base_cache = CacheConfig()
    base_vm = VirtualMemoryConfig()

    # 1. Associativity: Direct Mapped vs 2-Way vs 4-Way vs Fully Associative
    assoc_variants: list[tuple[str, MappingPolicy, int]] = [
        ("Direct Mapped", MappingPolicy.DIRECT_MAPPED, 1),
        ("2-Way SA", MappingPolicy.SET_ASSOCIATIVE, 2),
        ("4-Way SA", MappingPolicy.SET_ASSOCIATIVE, 4),
        ("Fully Assoc", MappingPolicy.FULLY_ASSOCIATIVE, 1),
    ]
    associativity_chart: list[AnalyticsSweepPoint] = []
    for label, mp, assoc in assoc_variants:
        cfg = base_cache.model_copy(
            update={"l1": base_cache.l1.model_copy(update={"mapping_policy": mp, "associativity": assoc})}
        )
        res = CacheHierarchySimulator(cfg).simulate(trace, trace_limit=1)
        associativity_chart.append(
            AnalyticsSweepPoint(
                label=label,
                primary_value=round(res.l1.hit_ratio * 100.0, 2),
                secondary_value=res.amat_cycles,
            )
        )

    # 2. Replacement Policy: FIFO vs LRU vs Random
    replacement_policy_chart: list[AnalyticsSweepPoint] = []
    for pol in (ReplacementPolicy.FIFO, ReplacementPolicy.LRU, ReplacementPolicy.RANDOM):
        cfg = base_cache.model_copy(
            update={"l1": base_cache.l1.model_copy(update={"replacement_policy": pol})}
        )
        res = CacheHierarchySimulator(cfg).simulate(trace, trace_limit=1)
        replacement_policy_chart.append(
            AnalyticsSweepPoint(
                label=pol.value.upper(),
                primary_value=round(res.l1.hit_ratio * 100.0, 2),
                secondary_value=res.amat_cycles,
            )
        )

    # 3. Cache Block Size: 16B, 32B, 64B, 128B
    block_size_chart: list[AnalyticsSweepPoint] = []
    for bs in (16, 32, 64, 128):
        cfg = base_cache.model_copy(
            update={"l1": base_cache.l1.model_copy(update={"block_size_bytes": bs})}
        )
        res = CacheHierarchySimulator(cfg).simulate(trace, trace_limit=1)
        block_size_chart.append(
            AnalyticsSweepPoint(
                label=f"{bs} B",
                primary_value=round(res.l1.hit_ratio * 100.0, 2),
                secondary_value=res.amat_cycles,
            )
        )

    # 4. Cache Capacity: 4 KB, 8 KB, 16 KB, 32 KB, 64 KB
    capacity_chart: list[AnalyticsSweepPoint] = []
    for kb in (4, 8, 16, 32, 64):
        cfg = base_cache.model_copy(
            update={"l1": base_cache.l1.model_copy(update={"size_kb": kb})}
        )
        res = CacheHierarchySimulator(cfg).simulate(trace, trace_limit=1)
        capacity_chart.append(
            AnalyticsSweepPoint(
                label=f"{kb} KB",
                primary_value=round(res.l1.hit_ratio * 100.0, 2),
                secondary_value=res.amat_cycles,
            )
        )

    # 5. TLB Size: 4, 8, 16, 32, 64 entries
    tlb_size_chart: list[AnalyticsSweepPoint] = []
    for tlb_n in (4, 8, 16, 32, 64):
        vm_cfg = base_vm.model_copy(update={"tlb_entries": tlb_n})
        vm_res = VirtualMemorySimulator(vm_cfg).simulate(trace, trace_limit=1).result
        tlb_size_chart.append(
            AnalyticsSweepPoint(
                label=f"{tlb_n} entries",
                primary_value=round(vm_res.tlb_hit_ratio * 100.0, 2),
                secondary_value=vm_res.avg_translation_cycles,
            )
        )

    # 6. Physical Frames: 8, 16, 32, 64, 128 frames
    physical_frames_chart: list[AnalyticsSweepPoint] = []
    for frames in (8, 16, 32, 64, 128):
        vm_cfg = base_vm.model_copy(update={"physical_frames": frames})
        vm_res = VirtualMemorySimulator(vm_cfg).simulate(trace, trace_limit=1).result
        physical_frames_chart.append(
            AnalyticsSweepPoint(
                label=f"{frames} frames",
                primary_value=float(vm_res.page_faults),
                secondary_value=round(vm_res.page_fault_rate * 100.0, 3),
            )
        )

    # 7. I/O Modes: PIO vs Interrupt vs DMA Cycle Stealing vs DMA Burst
    io_cmp = IOControllerSimulator(IOSimulationConfig()).compare_all()
    io_modes_chart = [
        AnalyticsSweepPoint(
            label=m.label.replace(" (Polling)", "").replace(" (Cycle Stealing)", " CS").replace(" (Burst Mode)", " Burst"),
            primary_value=m.cpu_availability_pct,
            secondary_value=float(m.cpu_busy_cycles),
            tertiary_value=float(m.bus_contention_cycles),
        )
        for m in io_cmp.methods
    ]

    # 8. Parallel Thread Scaling: 1, 2, 4, 8 threads
    par_res = ParallelProcessingSimulator().simulate(
        ParallelRequest(workload=workload, cache=base_cache, parallel=ParallelConfig(thread_count=4)),
        precomputed_trace=trace,
        booking_count_override=bundle.response.summary.booking_count,
        workload_digest_override=digest,
    )
    parallel_threads_chart = [
        AnalyticsSweepPoint(
            label=f"{pt.threads}T",
            primary_value=pt.modelled_speedup,
            secondary_value=pt.theoretical_amdahl_speedup,
            tertiary_value=pt.throughput_bookings_per_sec,
        )
        for pt in par_res.scaling_curve
    ]

    return AnalyticsEightChartsResponse(
        workload_digest=digest,
        associativity_chart=associativity_chart,
        replacement_policy_chart=replacement_policy_chart,
        block_size_chart=block_size_chart,
        capacity_chart=capacity_chart,
        tlb_size_chart=tlb_size_chart,
        physical_frames_chart=physical_frames_chart,
        io_modes_chart=io_modes_chart,
        parallel_threads_chart=parallel_threads_chart,
    )


def export_experiments_csv(repo: ExperimentRepository, experiment_id: str | None = None) -> str:
    """Export one or all experiments and their result metrics as RFC-4180 CSV."""
    if experiment_id is not None:
        exp = repo.get_experiment(experiment_id)
        records = [exp] if exp is not None else []
    else:
        records, _ = repo.list_experiments(limit=500, offset=0)

    buf = io.StringIO()
    fieldnames = [
        "experiment_id",
        "name",
        "module",
        "seed",
        "status",
        "created_at",
        "l1_hit_ratio",
        "l2_hit_ratio",
        "tlb_hit_ratio",
        "page_faults",
        "amat_cycles",
        "effective_cpi",
        "total_cpu_cycles",
        "fare_precision_error",
        "io_cpu_utilization",
        "parallel_speedup",
    ]
    writer = csv.DictWriter(buf, fieldnames=fieldnames)
    writer.writeheader()

    for exp in records:
        results = repo.get_results_for_experiment(exp.id)
        latest = results[0] if results else None
        writer.writerow(
            {
                "experiment_id": exp.id,
                "name": exp.name,
                "module": exp.module,
                "seed": exp.seed,
                "status": exp.status,
                "created_at": exp.created_at,
                "l1_hit_ratio": latest.l1_hit_ratio if latest else "",
                "l2_hit_ratio": latest.l2_hit_ratio if latest else "",
                "tlb_hit_ratio": latest.tlb_hit_ratio if latest else "",
                "page_faults": latest.page_faults if latest else "",
                "amat_cycles": latest.amat_cycles if latest else "",
                "effective_cpi": latest.effective_cpi if latest else "",
                "total_cpu_cycles": latest.total_cpu_cycles if latest else "",
                "fare_precision_error": latest.fare_precision_error if latest else "",
                "io_cpu_utilization": latest.io_cpu_utilization if latest else "",
                "parallel_speedup": latest.parallel_speedup if latest else "",
            }
        )

    return buf.getvalue()
