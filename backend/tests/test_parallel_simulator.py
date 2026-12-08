import pytest

from app.schemas.coa import CacheConfig, CacheLevelConfig, ParallelConfig, ParallelRequest
from app.schemas.common import MappingPolicy, MemoryOperation, WorkloadPattern, WritePolicy
from app.schemas.workload import MemoryAccessOp, WorkloadConfig
from app.simulator.cache.simulator import CacheHierarchySimulator
from app.simulator.parallel.simulator import ParallelProcessingSimulator, amdahls_law_speedup


def _op(step: int, booking_id: str, addr: int, op: MemoryOperation) -> MemoryAccessOp:
    return MemoryAccessOp(
        step=step,
        thread_id=0,
        booking_id=booking_id,
        hub_code="NDLS",
        op=op,
        virtual_address=addr,
        virtual_address_hex=f"0x{addr:08X}",
        size_bytes=8,
        region="test",
    )


def test_amdahls_law_formula_and_efficiency() -> None:
    assert amdahls_law_speedup(parallel_fraction=0.90, cores=1) == pytest.approx(1.0, rel=1e-4)
    assert amdahls_law_speedup(parallel_fraction=0.90, cores=2) == pytest.approx(1.0 / 0.55, rel=1e-4)
    assert amdahls_law_speedup(parallel_fraction=0.90, cores=4) == pytest.approx(1.0 / 0.325, rel=1e-4)
    assert amdahls_law_speedup(parallel_fraction=0.90, cores=8) == pytest.approx(1.0 / 0.2125, rel=1e-4)


def test_parallel_simulator_1_2_4_8_cores_and_reproducibility() -> None:
    req = ParallelRequest(
        workload=WorkloadConfig(seed=42, booking_count=120, pattern=WorkloadPattern.PEAK),
        cache=CacheConfig(
            l1=CacheLevelConfig(size_kb=16, block_size_bytes=32, associativity=4, hit_latency_cycles=1),
            l2=CacheLevelConfig(size_kb=256, block_size_bytes=64, associativity=8, hit_latency_cycles=12),
            ram_latency_cycles=96,
        ),
        parallel=ParallelConfig(thread_count=4, critical_section_fraction=0.10),
    )
    sim = ParallelProcessingSimulator()
    res_a = sim.simulate(req)
    res_b = sim.simulate(req)

    assert res_a.workload_digest == res_b.workload_digest
    assert res_a.active_threads == 4
    assert len(res_a.core_stats) == 4
    assert [pt.threads for pt in res_a.scaling_curve] == [1, 2, 4, 8]
    assert sum(c.memory_accesses for c in res_a.core_stats) == res_a.total_memory_accesses

    pt1, pt2, pt4, pt8 = res_a.scaling_curve
    assert pt1.modelled_speedup == pytest.approx(1.0, rel=1e-4)
    assert pt1.measured_speedup == pytest.approx(1.0, rel=1e-4)
    assert pt1.theoretical_amdahl_speedup == pytest.approx(1.0, rel=1e-4)
    assert pt8.theoretical_amdahl_speedup > pt4.theoretical_amdahl_speedup > pt2.theoretical_amdahl_speedup
    assert pt4.modelled_speedup > 1.0
    assert pt4.throughput_bookings_per_sec > pt1.throughput_bookings_per_sec


def test_private_l1_independence_and_coherence_invalidations() -> None:
    req = ParallelRequest(
        workload=WorkloadConfig(seed=42, booking_count=150, pattern=WorkloadPattern.PEAK),
        cache=CacheConfig(
            l1=CacheLevelConfig(size_kb=16, block_size_bytes=32, associativity=4, hit_latency_cycles=1),
            l2=CacheLevelConfig(size_kb=256, block_size_bytes=64, associativity=8, hit_latency_cycles=12),
            ram_latency_cycles=96,
        ),
        parallel=ParallelConfig(thread_count=8, coherence_penalty_cycles=18),
    )
    res = ParallelProcessingSimulator().simulate(req)
    pt1 = res.scaling_curve[0]
    pt8 = res.scaling_curve[3]

    assert pt1.l1_coherence_invalidations == 0
    assert pt8.l1_coherence_invalidations > 0
    assert len(res.core_stats) == 8
    assert all(c.l1_hits + c.l1_misses == c.memory_accesses for c in res.core_stats)
    assert pt8.modelled_speedup < pt8.theoretical_amdahl_speedup


def test_clean_and_dirty_peer_l1_invalidation_writeback() -> None:
    # Core 0 (B0) and Core 1 (B1) both touch 0x1000_0000:
    # Scenario A (clean peer): Core 0 READs 0x1000_0000 (clean in L1_0), then Core 1 WRITEs 0x1000_0000 -> 1 clean invalidation, 0 dirty coherence write-backs.
    # Scenario B (dirty peer): Core 0 WRITEs 0x1000_0000 (dirty in L1_0), then Core 1 WRITEs 0x1000_0000 -> 1 dirty invalidation, 1 coherence_dirty_writeback flushing to shared L2!
    cfg = CacheConfig(
        l1=CacheLevelConfig(size_kb=4, block_size_bytes=32, associativity=4, write_policy=WritePolicy.WRITE_BACK, hit_latency_cycles=1),
        l2=CacheLevelConfig(size_kb=16, block_size_bytes=64, associativity=8, write_policy=WritePolicy.WRITE_BACK, hit_latency_cycles=12),
        ram_latency_cycles=96,
    )
    sim = CacheHierarchySimulator(cfg)

    clean_trace = [
        _op(0, "B0", 0x1000_0000, MemoryOperation.READ),   # round 0 core 0
        _op(1, "B0", 0x1000_0040, MemoryOperation.READ),   # round 1 core 0
        _op(2, "B1", 0x1000_0080, MemoryOperation.READ),   # round 0 core 1
        _op(3, "B1", 0x1000_0000, MemoryOperation.WRITE),  # round 1 core 1 -> invalidates clean L1_0
    ]
    out_clean = sim.simulate_multicore(clean_trace, num_cores=2, coherence_penalty_cycles=18)
    assert out_clean.total_coherence_invalidations == 1
    assert out_clean.total_coherence_dirty_writebacks == 0
    assert out_clean.per_core[0].coherence_invalidations == 1
    assert out_clean.per_core[0].coherence_dirty_writebacks == 0

    dirty_trace = [
        _op(0, "B0", 0x1000_0000, MemoryOperation.WRITE),  # round 0 core 0 -> dirty in L1_0
        _op(1, "B0", 0x1000_0040, MemoryOperation.READ),   # round 1 core 0
        _op(2, "B1", 0x1000_0080, MemoryOperation.READ),   # round 0 core 1
        _op(3, "B1", 0x1000_0000, MemoryOperation.WRITE),  # round 1 core 1 -> invalidates dirty L1_0, flushes to L2!
    ]
    out_dirty = sim.simulate_multicore(dirty_trace, num_cores=2, coherence_penalty_cycles=18)
    assert out_dirty.total_coherence_invalidations == 1
    assert out_dirty.total_coherence_dirty_writebacks == 1
    assert out_dirty.per_core[0].coherence_dirty_writebacks == 1
    assert out_dirty.per_core[0].l1_write_backs == 0  # kept distinct from eviction write-backs
    # Flushing dirty peer line to L2 incurs L2 write access + extra L2 latency compared to clean invalidation
    assert out_dirty.l2_hits > out_clean.l2_hits
    assert out_dirty.per_core[1].memory_stall_cycles > out_clean.per_core[1].memory_stall_cycles


def test_fair_shared_l2_arbitration_does_not_favor_core0() -> None:
    # 4 cores execute identical independent cold-miss sequences (no overlap, no coherence):
    # Under rotating round-robin priority, Core 0 and Core 3 must receive equal (within 1 round) L2 contention!
    cfg = CacheConfig(
        l1=CacheLevelConfig(size_kb=4, block_size_bytes=32, associativity=1, mapping_policy=MappingPolicy.DIRECT_MAPPED, hit_latency_cycles=1),
        l2=CacheLevelConfig(size_kb=64, block_size_bytes=64, associativity=8, hit_latency_cycles=12),
        ram_latency_cycles=96,
    )
    trace: list[MemoryAccessOp] = []
    step = 0
    for r in range(16):  # 16 rounds divisible by 4 cores => exact symmetry
        for c in range(4):
            addr = 0x2000_0000 + (c * 0x100_0000) + (r * 0x1000)
            trace.append(_op(step, f"B{c}", addr, MemoryOperation.READ))
            step += 1

    # Reorder by booking so simulate_multicore groups B0..B3 into cores 0..3
    grouped = sorted(trace, key=lambda op: op.booking_id)
    out = CacheHierarchySimulator(cfg).simulate_multicore(grouped, num_cores=4)
    stalls = [c.memory_stall_cycles for c in out.per_core]
    contention = [c.shared_l2_contention_cycles for c in out.per_core]
    assert contention[0] > 0
    assert len(set(contention)) == 1  # exact equal contention across all 4 cores!
    assert len(set(stalls)) == 1
