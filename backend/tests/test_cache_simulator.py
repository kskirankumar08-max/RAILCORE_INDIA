import pytest
from pydantic import ValidationError

from app.schemas.coa import CacheConfig, CacheLevelConfig
from app.schemas.common import MappingPolicy, MemoryOperation, ReplacementPolicy, WritePolicy
from app.schemas.workload import MemoryAccessOp
from app.simulator.cache.simulator import CacheHierarchySimulator, decompose_address


def _op(addr: int, op: MemoryOperation = MemoryOperation.READ, thread_id: int = 0, step: int = 0) -> MemoryAccessOp:
    return MemoryAccessOp(
        step=step,
        thread_id=thread_id,
        booking_id="PNR-TEST-1",
        hub_code="NDLS",
        op=op,
        virtual_address=addr,
        virtual_address_hex=f"0x{addr:08X}",
        size_bytes=8,
        region="test",
    )


def test_address_decomposition_all_mappings() -> None:
    # 16 KB, 32 B block => 512 blocks, 4-way => 128 sets => offset=5, index=7, tag=20
    geom_sa = CacheLevelConfig(size_kb=16, block_size_bytes=32, associativity=4, mapping_policy=MappingPolicy.SET_ASSOCIATIVE)
    dec_sa = decompose_address(0x1000_03E4, geom_sa)
    assert (dec_sa.offset_bits, dec_sa.index_bits, dec_sa.tag_bits) == (5, 7, 20)
    assert dec_sa.offset == (0x1000_03E4 & 0x1F)
    assert dec_sa.set_index == ((0x1000_03E4 >> 5) & 0x7F)
    assert dec_sa.tag == (0x1000_03E4 >> 12)

    # Direct mapped: 16 KB, 32 B block => 512 sets => offset=5, index=9, tag=18
    geom_dm = CacheLevelConfig(size_kb=16, block_size_bytes=32, associativity=1, mapping_policy=MappingPolicy.DIRECT_MAPPED)
    dec_dm = decompose_address(0x1000_03E4, geom_dm)
    assert (dec_dm.offset_bits, dec_dm.index_bits, dec_dm.tag_bits) == (5, 9, 18)

    # Fully associative: 16 KB, 32 B block => 1 set => offset=5, index=0, tag=27
    geom_fa = CacheLevelConfig(size_kb=16, block_size_bytes=32, associativity=1, mapping_policy=MappingPolicy.FULLY_ASSOCIATIVE)
    dec_fa = decompose_address(0x1000_03E4, geom_fa)
    assert (dec_fa.offset_bits, dec_fa.index_bits, dec_fa.tag_bits) == (5, 0, 27)
    assert dec_fa.set_index == 0


def test_invalid_cache_configurations_rejected() -> None:
    with pytest.raises(ValidationError):
        CacheLevelConfig(size_kb=12, block_size_bytes=32, associativity=4)  # non-power-of-2 size
    with pytest.raises(ValidationError):
        CacheLevelConfig(size_kb=1, block_size_bytes=64, associativity=32, mapping_policy=MappingPolicy.SET_ASSOCIATIVE)  # assoc > blocks (16)


def test_direct_mapped_conflict_miss_vs_set_associative() -> None:
    # 1 KB L1, 64 B block => 16 blocks.
    # Direct mapped: stride 1024 B maps to set 0 every time -> conflict misses!
    # 2-way set associative: 8 sets, stride 1024 B maps to set 0 with 2 ways -> hits on repeat!
    trace = [_op(0x0000), _op(0x0400), _op(0x0000), _op(0x0400)]

    dm_cfg = CacheConfig(
        l1=CacheLevelConfig(size_kb=1, block_size_bytes=64, associativity=1, mapping_policy=MappingPolicy.DIRECT_MAPPED, hit_latency_cycles=1),
        l2=CacheLevelConfig(size_kb=4, block_size_bytes=64, associativity=2, mapping_policy=MappingPolicy.SET_ASSOCIATIVE, hit_latency_cycles=10),
        ram_latency_cycles=80,
    )
    sa_cfg = CacheConfig(
        l1=CacheLevelConfig(size_kb=1, block_size_bytes=64, associativity=2, mapping_policy=MappingPolicy.SET_ASSOCIATIVE, hit_latency_cycles=1),
        l2=CacheLevelConfig(size_kb=4, block_size_bytes=64, associativity=2, mapping_policy=MappingPolicy.SET_ASSOCIATIVE, hit_latency_cycles=10),
        ram_latency_cycles=80,
    )

    res_dm = CacheHierarchySimulator(dm_cfg).simulate(trace)
    res_sa = CacheHierarchySimulator(sa_cfg).simulate(trace)

    assert res_dm.l1.hits == 0 and res_dm.l1.misses == 4
    assert res_sa.l1.hits == 2 and res_sa.l1.misses == 2


def test_replacement_policies_fifo_lru_and_deterministic_random() -> None:
    # 1 KB cache, 256 B block => 4 blocks, fully associative? Wait: let's test 2-way set associative with 1 KB, 256 B => 2 sets, 2 ways.
    # Addresses mapping to set 0: 0x0000 (tag 0), 0x0200 (tag 1), 0x0400 (tag 2)
    # Sequence: A(0), B(1), A(0) -> hit refreshes A in LRU, NOT in FIFO! Then C(2):
    # - LRU evicts B, so next A(0) is HIT.
    # - FIFO evicts A, so next A(0) is MISS.
    trace = [_op(0x0000), _op(0x0200), _op(0x0000), _op(0x0400), _op(0x0000)]

    def make_cfg(policy: ReplacementPolicy) -> CacheConfig:
        return CacheConfig(
            l1=CacheLevelConfig(
                size_kb=1,
                block_size_bytes=256,
                associativity=2,
                mapping_policy=MappingPolicy.SET_ASSOCIATIVE,
                replacement_policy=policy,
                hit_latency_cycles=1,
            ),
            l2=CacheLevelConfig(size_kb=8, block_size_bytes=256, associativity=4, hit_latency_cycles=10),
            ram_latency_cycles=80,
            random_seed=77,
        )

    lru_res = CacheHierarchySimulator(make_cfg(ReplacementPolicy.LRU)).simulate(trace)
    fifo_res = CacheHierarchySimulator(make_cfg(ReplacementPolicy.FIFO)).simulate(trace)
    rand_res_1 = CacheHierarchySimulator(make_cfg(ReplacementPolicy.RANDOM)).simulate(trace)
    rand_res_2 = CacheHierarchySimulator(make_cfg(ReplacementPolicy.RANDOM)).simulate(trace)

    assert lru_res.l1.hits == 2  # step 2 and step 4
    assert fifo_res.l1.hits == 1  # step 2 only; step 4 misses because A was evicted
    assert rand_res_1.l1.hits == rand_res_2.l1.hits
    assert rand_res_1.total_stall_cycles == rand_res_2.total_stall_cycles


def test_write_back_dirty_bit_eviction_vs_write_through() -> None:
    # 1 KB, 256 B block, Direct Mapped => 4 sets (stride 1024 B hits same set 0)
    # Write to 0x0000 (miss -> load + dirty=1), then read 0x0400 (miss -> evicts dirty 0x0000 -> write-back=1!)
    trace = [
        _op(0x0000, MemoryOperation.WRITE),
        _op(0x0400, MemoryOperation.READ),
    ]

    wb_cfg = CacheConfig(
        l1=CacheLevelConfig(size_kb=1, block_size_bytes=256, associativity=1, mapping_policy=MappingPolicy.DIRECT_MAPPED, write_policy=WritePolicy.WRITE_BACK, hit_latency_cycles=1),
        l2=CacheLevelConfig(size_kb=4, block_size_bytes=256, associativity=2, write_policy=WritePolicy.WRITE_BACK, hit_latency_cycles=10),
        ram_latency_cycles=80,
    )
    wt_cfg = CacheConfig(
        l1=CacheLevelConfig(size_kb=1, block_size_bytes=256, associativity=1, mapping_policy=MappingPolicy.DIRECT_MAPPED, write_policy=WritePolicy.WRITE_THROUGH, hit_latency_cycles=1),
        l2=CacheLevelConfig(size_kb=4, block_size_bytes=256, associativity=2, write_policy=WritePolicy.WRITE_THROUGH, hit_latency_cycles=10),
        ram_latency_cycles=80,
    )

    wb_res = CacheHierarchySimulator(wb_cfg).simulate(trace)
    wt_res = CacheHierarchySimulator(wt_cfg).simulate(trace)

    assert wb_res.l1.evictions == 1
    assert wb_res.l1.write_backs == 1
    assert wt_res.l1.write_backs == 0
    assert wt_res.l1.write_through_writes >= 1


def test_l1_miss_l2_hit_and_amat_cpi_formula() -> None:
    # L1: 1 KB (256B block, direct mapped) -> 4 blocks; L2: 4 KB (256B block, 4-way) -> 16 blocks
    # Access 0x0000 (cold miss L1, L2, RAM), then 0x0400 (evicts 0x0000 in L1, still in L2!), then 0x0000 (L1 miss, L2 HIT!)
    trace = [_op(0x0000), _op(0x0400), _op(0x0000)]
    cfg = CacheConfig(
        l1=CacheLevelConfig(size_kb=1, block_size_bytes=256, associativity=1, mapping_policy=MappingPolicy.DIRECT_MAPPED, hit_latency_cycles=1),
        l2=CacheLevelConfig(size_kb=4, block_size_bytes=256, associativity=4, mapping_policy=MappingPolicy.SET_ASSOCIATIVE, hit_latency_cycles=12),
        ram_latency_cycles=96,
        base_cpi=1.0,
        mem_accesses_per_instruction=0.5,
    )
    res = CacheHierarchySimulator(cfg).simulate(trace)

    assert res.l1.hits == 0 and res.l1.misses == 3
    assert res.l2.hits == 1 and res.l2.misses == 2
    assert res.ram_accesses == 2

    # AMAT = 1 + 1.0 * (12 + (2/3) * 96) = 1 + 12 + 64 = 77.0
    expected_amat = 1.0 + (3 / 3) * (12.0 + (2 / 3) * 96.0)
    assert res.amat_cycles == pytest.approx(expected_amat, rel=1e-4)
    # CPI = 1.0 + 0.5 * (77.0 - 1.0) = 39.0
    assert res.estimated_cpi == pytest.approx(39.0, rel=1e-4)


def test_private_l1_per_thread_vs_shared_l2() -> None:
    # Two threads access the same address 0x0000:
    # Shared L1 -> second thread hits in L1 (1 hit, 1 miss).
    # Private L1 -> second thread misses in its own L1 and hits in shared L2 (0 L1 hits, 2 L1 misses, 1 L2 hit).
    trace = [_op(0x0000, thread_id=0, step=0), _op(0x0000, thread_id=1, step=1)]
    cfg = CacheConfig(
        l1=CacheLevelConfig(size_kb=4, block_size_bytes=32, associativity=4, hit_latency_cycles=1),
        l2=CacheLevelConfig(size_kb=16, block_size_bytes=64, associativity=8, hit_latency_cycles=12),
        ram_latency_cycles=96,
        private_l1_per_thread=True,
    )
    res = CacheHierarchySimulator(cfg).simulate(trace)
    assert res.private_l1_per_thread is True
    assert res.l1.hits == 0
    assert res.l1.misses == 2
    assert res.l2.hits == 1
    assert res.ram_accesses == 1


def test_cache_strict_32bit_address_validation() -> None:
    cfg = CacheConfig()
    # Zero and maximum 32-bit addresses must be accepted without truncation errors
    dec_zero = decompose_address(0, cfg.l1)
    assert dec_zero.address == 0
    dec_max = decompose_address(0xFFFF_FFFF, cfg.l1)
    assert dec_max.address == 0xFFFF_FFFF

    sim = CacheHierarchySimulator(cfg)
    boundary_res = sim.simulate([_op(0), _op(0xFFFF_FFFF, step=1)])
    assert boundary_res.total_accesses == 2

    # Negative and >32-bit addresses must be rejected rather than silently wrapped
    with pytest.raises(ValueError):
        decompose_address(-1, cfg.l1)
    with pytest.raises(ValueError):
        decompose_address(0x1_0000_0000, cfg.l1)

    bad_op_neg = MemoryAccessOp.model_construct(
        step=0, thread_id=0, booking_id="B0", hub_code="NDLS",
        op=MemoryOperation.READ, virtual_address=-4, virtual_address_hex="-0x4",
        size_bytes=8, region="test",
    )
    bad_op_high = MemoryAccessOp.model_construct(
        step=0, thread_id=0, booking_id="B0", hub_code="NDLS",
        op=MemoryOperation.READ, virtual_address=0x1_0000_0004, virtual_address_hex="0x100000004",
        size_bytes=8, region="test",
    )
    with pytest.raises(ValueError):
        sim.simulate([bad_op_neg])
    with pytest.raises(ValueError):
        sim.simulate([bad_op_high])

    # Out-of-range physical address must be rejected before cache simulation
    with pytest.raises(ValueError):
        sim.simulate([_op(0x1000)], physical_addresses=[-8])
    with pytest.raises(ValueError):
        sim.simulate([_op(0x1000)], physical_addresses=[0x1_0000_0000])
