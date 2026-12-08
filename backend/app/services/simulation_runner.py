from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
import threading
from typing import Callable
from uuid import uuid4

from app.core.config import settings
from app.db.repository import ExperimentRepository
from app.schemas.coa import (
    ArithmeticCalculateRequest,
    CPIComponentBreakdown,
    IOSimulationConfig,
    ParallelRequest,
    SimulationJobStatus,
    UnifiedCycleBreakdown,
    UnifiedSimulationRequest,
    UnifiedSimulationResult,
)
from app.schemas.common import ModuleType
from app.simulator.cache.simulator import CacheHierarchySimulator
from app.simulator.floating_point.simulator import IEEE754FareSimulator
from app.simulator.io_controller.simulator import IOControllerSimulator
from app.simulator.parallel.simulator import ParallelProcessingSimulator
from app.simulator.virtual_memory.simulator import VirtualMemorySimulator
from app.simulator.workload.generator import TicketingWorkloadGenerator


def run_unified_simulation(
    req: UnifiedSimulationRequest,
    *,
    progress_cb: Callable[[int, str], None] | None = None,
    cancel_event: threading.Event | None = None,
    before_commit_cb: Callable[[], None] | None = None,
) -> UnifiedSimulationResult:
    """Execute end-to-end 6-module RAILCORE INDIA simulation and optionally persist to SQLite."""
    def _check_cancel() -> None:
        if cancel_event is not None and cancel_event.is_set():
            raise InterruptedError("Simulation cancelled by user")

    if progress_cb:
        progress_cb(10, "Generating deterministic ticketing workload")
    _check_cancel()

    bundle = TicketingWorkloadGenerator().generate_bundle(req.workload)
    trace = bundle.memory_ops
    digest = bundle.response.summary.trace_digest

    if progress_cb:
        progress_cb(30, "Translating virtual addresses (TLB & Page Table)")
    _check_cancel()

    vm_outcome = VirtualMemorySimulator(req.vm).simulate(trace, trace_limit=20)

    if progress_cb:
        progress_cb(50, "Simulating L1/L2/RAM cache hierarchy")
    _check_cancel()

    cache_res = CacheHierarchySimulator(req.cache).simulate(
        trace,
        physical_addresses=vm_outcome.physical_addresses,
        trace_limit=20,
    )

    if progress_cb:
        progress_cb(65, "Evaluating IEEE 754 fare precision & I/O controller")
    _check_cancel()

    fp_res = IEEE754FareSimulator().evaluate(
        ArithmeticCalculateRequest(
            base_fare=Decimal("1245.50"),
            gst_percent=Decimal("5.0"),
            tatkal_percent=Decimal("30.0"),
            cancellation_percent=Decimal("25.0"),
            batch_bookings=min(1000, bundle.response.summary.booking_count),
        )
    )
    total_io_bytes = sum(r.bytes_count for r in bundle.io_requests)
    aligned_io_bytes = max(4, min(16_777_216, (total_io_bytes // 4) * 4))
    io_cmp = IOControllerSimulator(IOSimulationConfig(transfer_size_bytes=aligned_io_bytes)).compare_all()
    io_selected = next(
        (m for m in io_cmp.methods if m.mode == req.io_mode),
        io_cmp.methods[0],
    )

    if progress_cb:
        progress_cb(82, "Running 1/2/4/8-thread parallel scaling")
    _check_cancel()

    par_res = ParallelProcessingSimulator().simulate(
        ParallelRequest(workload=req.workload, cache=req.cache, parallel=req.parallel),
        precomputed_trace=trace,
        booking_count_override=bundle.response.summary.booking_count,
        workload_digest_override=digest,
        cancel_check=_check_cancel,
    )

    active_pt = next(
        (pt for pt in par_res.scaling_curve if pt.threads == req.parallel.thread_count),
        par_res.scaling_curve[0],
    )

    # Reconciled integer cycle & CPI breakdown across all subsystems (no double-counting):
    # - base_compute_cycles: ideal core instruction compute cycles at base_cpi
    # - cache_stall_cycles: excess memory stall beyond L1 hit latency (RAM/L2 misses)
    # - vm_stall_cycles: TLB miss page-table walk + page-fault service cycles
    # - io_cpu_cycles: selected I/O mode CPU busy cycles + DMA bus contention (excludes overlapped device wait)
    # - coherence_stall_cycles: snoop invalidation penalties + dirty peer L1 write-backs to L2
    mem_per_inst = req.cache.mem_accesses_per_instruction
    est_instructions = max(1.0, len(trace) / mem_per_inst)
    base_compute_cycles = round(est_instructions * req.parallel.base_cpi)
    cache_stall_cycles = round(len(trace) * max(0.0, cache_res.amat_cycles - req.cache.l1.hit_latency_cycles))
    vm_stall_cycles = int(vm_outcome.result.total_vm_stall_cycles)
    io_cpu_cycles = int(io_selected.cpu_busy_cycles + io_selected.bus_contention_cycles)
    coherence_stall_cycles = int(
        active_pt.l1_coherence_invalidations * req.parallel.coherence_penalty_cycles
        + active_pt.coherence_dirty_writebacks * req.cache.l2.hit_latency_cycles
    )
    total_cpu_cycles = (
        base_compute_cycles
        + cache_stall_cycles
        + vm_stall_cycles
        + io_cpu_cycles
        + coherence_stall_cycles
    )

    base_cpi = base_compute_cycles / est_instructions
    cache_stall_cpi = cache_stall_cycles / est_instructions
    vm_stall_cpi = vm_stall_cycles / est_instructions
    io_stall_cpi = io_cpu_cycles / est_instructions
    coherence_stall_cpi = coherence_stall_cycles / est_instructions
    effective_cpi = total_cpu_cycles / est_instructions

    cpi_breakdown = CPIComponentBreakdown(
        base_cpi=round(base_cpi, 4),
        cache_stall_cpi=round(cache_stall_cpi, 4),
        vm_stall_cpi=round(vm_stall_cpi, 4),
        io_stall_cpi=round(io_stall_cpi, 4),
        coherence_stall_cpi=round(coherence_stall_cpi, 4),
        effective_cpi=round(effective_cpi, 4),
    )
    cycle_breakdown = UnifiedCycleBreakdown(
        base_compute_cycles=base_compute_cycles,
        cache_stall_cycles=cache_stall_cycles,
        vm_stall_cycles=vm_stall_cycles,
        io_cpu_cycles=io_cpu_cycles,
        coherence_stall_cycles=coherence_stall_cycles,
    )

    result = UnifiedSimulationResult(
        workload_digest=digest,
        total_bookings=bundle.response.summary.booking_count,
        total_memory_accesses=len(trace),
        l1_hit_ratio=cache_res.l1.hit_ratio,
        l2_hit_ratio=cache_res.l2.hit_ratio,
        amat_cycles=cache_res.amat_cycles,
        tlb_hit_ratio=vm_outcome.result.tlb_hit_ratio,
        page_faults=vm_outcome.result.page_faults,
        fare_precision_error=fp_res.batch_abs_error,
        io_selected_mode=req.io_mode,
        io_best_mode=io_cmp.best_cpu_efficiency_mode,
        io_cpu_availability_pct=io_selected.cpu_availability_pct,
        io_elapsed_transfer_cycles=io_selected.total_transfer_cycles,
        parallel_threads=req.parallel.thread_count,
        parallel_speedup=active_pt.modelled_speedup,
        parallel_efficiency_pct=active_pt.modelled_efficiency_pct,
        cpi_breakdown=cpi_breakdown,
        cycle_breakdown=cycle_breakdown,
        total_cpu_cycles=total_cpu_cycles,
    )

    _check_cancel()

    if req.persist:
        if before_commit_cb is not None:
            before_commit_cb()
        if progress_cb:
            progress_cb(94, "Persisting simulation metrics to SQLite")
        repo = ExperimentRepository(settings.sqlite_db_path)
        exp, _ = repo.save_experiment_bundle(
            name=req.experiment_name,
            description=f"Unified 6-module simulation ({req.workload.pattern.value}, {req.parallel.thread_count}T, {req.io_mode.value})",
            module=ModuleType.UNIFIED,
            seed=req.workload.seed,
            config=req.model_dump(mode="json", exclude={"persist", "experiment_name"}),
            status="completed",
            l1_hit_ratio=result.l1_hit_ratio,
            l2_hit_ratio=result.l2_hit_ratio,
            tlb_hit_ratio=result.tlb_hit_ratio,
            page_faults=result.page_faults,
            amat_cycles=result.amat_cycles,
            effective_cpi=result.cpi_breakdown.effective_cpi,
            total_cpu_cycles=result.total_cpu_cycles,
            fare_precision_error=result.fare_precision_error,
            io_cpu_utilization=result.io_cpu_availability_pct,
            parallel_speedup=result.parallel_speedup,
            metrics=result.model_dump(mode="json"),
            hub_rows=[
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
        result = result.model_copy(update={"experiment_id": exp.id})

    if progress_cb:
        progress_cb(100, "Completed")

    return result


class SimulationJobManager:
    """Thread-safe background runner for long-running unified simulations."""

    def __init__(self) -> None:
        self._jobs: dict[str, SimulationJobStatus] = {}
        self._cancels: dict[str, threading.Event] = {}
        self._lock = threading.Lock()
        self._executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="railcore-sim")

    async def submit(self, req: UnifiedSimulationRequest) -> SimulationJobStatus:
        job_id = str(uuid4())
        cancel_event = threading.Event()
        initial = SimulationJobStatus(
            job_id=job_id,
            status="queued",
            progress_pct=0,
            stage="Queued",
        )
        with self._lock:
            self._jobs[job_id] = initial
            self._cancels[job_id] = cancel_event

        self._executor.submit(self._run_job_sync, job_id, req, cancel_event)
        return initial

    def _run_job_sync(
        self,
        job_id: str,
        req: UnifiedSimulationRequest,
        cancel_event: threading.Event,
    ) -> None:
        def update_progress(pct: int, stage: str) -> None:
            with self._lock:
                cur = self._jobs[job_id]
                if cur.status in {"queued", "running"}:
                    self._jobs[job_id] = cur.model_copy(
                        update={"status": "running", "progress_pct": pct, "stage": stage}
                    )

        def before_commit() -> None:
            with self._lock:
                cur = self._jobs[job_id]
                if cancel_event.is_set() or cur.status == "cancelled":
                    raise InterruptedError("Simulation cancelled before database commit")
                self._jobs[job_id] = cur.model_copy(
                    update={
                        "status": "committing",
                        "progress_pct": 94,
                        "stage": "Persisting simulation metrics to SQLite",
                    }
                )

        try:
            with self._lock:
                if cancel_event.is_set() or self._jobs[job_id].status == "cancelled":
                    raise InterruptedError("Simulation cancelled before start")
            update_progress(5, "Starting simulation")
            res = run_unified_simulation(
                req,
                progress_cb=update_progress,
                cancel_event=cancel_event,
                before_commit_cb=before_commit,
            )
            with self._lock:
                if self._jobs[job_id].status == "cancelled":
                    return
                self._jobs[job_id] = SimulationJobStatus(
                    job_id=job_id,
                    status="completed",
                    progress_pct=100,
                    stage="Completed",
                    experiment_id=res.experiment_id,
                    result=res,
                )
        except InterruptedError:
            with self._lock:
                self._jobs[job_id] = SimulationJobStatus(
                    job_id=job_id,
                    status="cancelled",
                    progress_pct=0,
                    stage="Cancelled",
                )
        except Exception as exc:
            with self._lock:
                self._jobs[job_id] = SimulationJobStatus(
                    job_id=job_id,
                    status="failed",
                    progress_pct=0,
                    stage="Failed",
                    error=str(exc),
                )

    def get(self, job_id: str) -> SimulationJobStatus | None:
        with self._lock:
            return self._jobs.get(job_id)

    def cancel(self, job_id: str) -> SimulationJobStatus | None:
        with self._lock:
            ev = self._cancels.get(job_id)
            cur = self._jobs.get(job_id)
            if ev is None or cur is None:
                return None
            if cur.status in {"queued", "running"}:
                ev.set()
                self._jobs[job_id] = cur.model_copy(
                    update={"status": "cancelled", "stage": "Cancelling"}
                )
            return self._jobs[job_id]


job_manager = SimulationJobManager()
