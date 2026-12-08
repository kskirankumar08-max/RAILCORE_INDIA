from collections.abc import Callable, Sequence

from app.schemas.coa import (
    CoreCacheStat,
    ParallelRequest,
    ParallelResult,
    ThreadScalePoint,
)
from app.schemas.workload import MemoryAccessOp
from app.simulator.cache.simulator import CacheHierarchySimulator
from app.simulator.workload.generator import TicketingWorkloadGenerator


def amdahls_law_speedup(*, parallel_fraction: float, cores: int) -> float:
    """Compute theoretical Amdahl's Law speedup: 1 / ((1 - P) + P / N)."""
    if cores < 1:
        raise ValueError("cores must be >= 1")
    serial_fraction = 1.0 - parallel_fraction
    denom = serial_fraction + (parallel_fraction / cores)
    return 1.0 / denom if denom > 0 else 1.0


class ParallelProcessingSimulator:
    """Evaluates 1, 2, 4, and 8 booking cores with private L1 and shared L2 caches."""

    def __init__(self) -> None:
        self._workload_gen = TicketingWorkloadGenerator()

    def simulate(
        self,
        request: ParallelRequest,
        *,
        precomputed_trace: Sequence[MemoryAccessOp] | None = None,
        booking_count_override: int | None = None,
        workload_digest_override: str | None = None,
        experiment_id: str | None = None,
        cancel_check: Callable[[], None] | None = None,
    ) -> ParallelResult:
        if precomputed_trace is not None:
            trace = precomputed_trace
            total_bookings = booking_count_override or request.workload.booking_count
            digest = workload_digest_override or "custom"
        else:
            bundle = self._workload_gen.generate_bundle(request.workload)
            trace = bundle.memory_ops
            total_bookings = bundle.response.summary.booking_count
            digest = bundle.response.summary.trace_digest

        cache_sim = CacheHierarchySimulator(request.cache)
        p_cfg = request.parallel
        serial_fraction = p_cfg.critical_section_fraction
        parallel_fraction = 1.0 - serial_fraction
        mem_per_inst = request.cache.mem_accesses_per_instruction
        clock_hz = p_cfg.cpu_clock_mhz * 1_000_000.0

        scaling_curve: list[ThreadScalePoint] = []
        active_core_stats: list[CoreCacheStat] = []
        active_l2_hits = 0
        active_l2_misses = 0
        active_l2_hit_ratio = 0.0
        baseline_cycles_t1 = 1

        for n_cores in (1, 2, 4, 8):
            if cancel_check is not None:
                cancel_check()
            mc = cache_sim.simulate_multicore(
                trace,
                num_cores=n_cores,
                coherence_penalty_cycles=p_cfg.coherence_penalty_cycles,
            )

            core_total_cycles_list: list[int] = []
            core_stats_for_n: list[CoreCacheStat] = []

            for c in mc.per_core:
                inst_count = max(1, round(c.memory_accesses / mem_per_inst)) if c.memory_accesses > 0 else 0
                base_compute = round(inst_count * p_cfg.base_cpi)
                # Core total cycles = base instruction execution + private L1/shared L2/coherence memory cycles
                c_total = base_compute + c.memory_stall_cycles
                core_total_cycles_list.append(c_total)
                hr = (c.l1_hits / c.memory_accesses) if c.memory_accesses > 0 else 0.0
                core_stats_for_n.append(
                    CoreCacheStat(
                        core_id=c.core_id,
                        memory_accesses=c.memory_accesses,
                        instructions_executed=inst_count,
                        l1_hits=c.l1_hits,
                        l1_misses=c.l1_misses,
                        l1_hit_ratio=round(hr, 6),
                        l1_evictions=c.l1_evictions,
                        l1_write_backs=c.l1_write_backs,
                        coherence_invalidations=c.coherence_invalidations,
                        coherence_dirty_writebacks=c.coherence_dirty_writebacks,
                        shared_l2_contention_cycles=c.shared_l2_contention_cycles,
                        core_execution_cycles=c_total,
                    )
                )

            sum_core_work = sum(core_total_cycles_list)
            max_core_work = max(core_total_cycles_list, default=0)

            if n_cores == 1:
                total_cycles = max(1, sum_core_work)
                baseline_cycles_t1 = total_cycles
            else:
                serial_cycles = serial_fraction * sum_core_work
                parallel_makespan = parallel_fraction * max_core_work
                sync_overhead = (n_cores - 1) * p_cfg.sync_barrier_cycles_per_thread
                total_cycles = max(1, round(serial_cycles + parallel_makespan + sync_overhead))

            modelled_speedup = baseline_cycles_t1 / total_cycles
            modelled_eff = (modelled_speedup / n_cores) * 100.0
            theo_speedup = amdahls_law_speedup(parallel_fraction=parallel_fraction, cores=n_cores)
            theo_eff = (theo_speedup / n_cores) * 100.0

            elapsed_sec = total_cycles / clock_hz
            throughput_bookings = (total_bookings / elapsed_sec) if elapsed_sec > 0 else 0.0
            throughput_mops = ((len(trace) / 1_000_000.0) / elapsed_sec) if elapsed_sec > 0 else 0.0

            l1_hits_all = sum(c.l1_hits for c in mc.per_core)
            l1_hr_all = (l1_hits_all / len(trace)) if len(trace) > 0 else 0.0

            scaling_curve.append(
                ThreadScalePoint(
                    threads=n_cores,
                    total_cycles=total_cycles,
                    throughput_bookings_per_sec=round(throughput_bookings, 2),
                    throughput_mops_per_sec=round(throughput_mops, 4),
                    modelled_speedup=round(modelled_speedup, 4),
                    measured_speedup=round(modelled_speedup, 4),
                    theoretical_amdahl_speedup=round(theo_speedup, 4),
                    modelled_efficiency_pct=round(modelled_eff, 2),
                    measured_efficiency_pct=round(modelled_eff, 2),
                    theoretical_efficiency_pct=round(theo_eff, 2),
                    l1_hit_ratio=round(l1_hr_all, 6),
                    l1_coherence_invalidations=mc.total_coherence_invalidations,
                    coherence_dirty_writebacks=mc.total_coherence_dirty_writebacks,
                    shared_l2_hit_ratio=mc.l2_hit_ratio,
                    amat_cycles=mc.amat_cycles,
                )
            )

            if n_cores == p_cfg.thread_count:
                active_core_stats = core_stats_for_n
                active_l2_hits = mc.l2_hits
                active_l2_misses = mc.l2_misses
                active_l2_hit_ratio = mc.l2_hit_ratio

        return ParallelResult(
            experiment_id=experiment_id,
            workload_digest=digest,
            active_threads=p_cfg.thread_count,
            serial_fraction=round(serial_fraction, 4),
            parallel_fraction=round(parallel_fraction, 4),
            total_bookings=total_bookings,
            total_memory_accesses=len(trace),
            core_stats=active_core_stats,
            shared_l2_hits=active_l2_hits,
            shared_l2_misses=active_l2_misses,
            shared_l2_hit_ratio=active_l2_hit_ratio,
            scaling_curve=scaling_curve,
            assumptions={
                "model_type": "Hybrid trace-simulated cache/coherence with analytical Amdahl weighting (not a discrete-event execution simulator).",
                "amdahl_formula": "Speedup(N) = 1 / ((1 - P) + P / N)",
                "efficiency_formula": "Efficiency(N) = Speedup(N) / N",
                "serial_fraction": serial_fraction,
                "parallel_fraction": parallel_fraction,
                "l2_arbitration": "Deterministic rotating round-robin shared L2 port arbitration ((round_idx + offset) % N).",
                "coherence_model": "Independent private L1 caches per core sharing L2; peer L1 blocks invalidated on write with coherence penalty and dirty peer lines flushed to shared L2 prior to invalidation.",
            },
        )
