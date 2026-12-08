import pytest
from pydantic import ValidationError

from app.schemas.coa import VirtualMemoryConfig
from app.schemas.common import MemoryOperation, PageReplacementPolicy
from app.schemas.workload import MemoryAccessOp
from app.simulator.virtual_memory.simulator import VirtualMemorySimulator


def _vm_op(vaddr: int, op: MemoryOperation = MemoryOperation.READ, step: int = 0) -> MemoryAccessOp:
    return MemoryAccessOp(
        step=step,
        thread_id=0,
        booking_id="PNR-VM-1",
        hub_code="CSMT",
        op=op,
        virtual_address=vaddr,
        virtual_address_hex=f"0x{vaddr:08X}",
        size_bytes=8,
        region="test",
    )


def test_invalid_vm_config_rejected() -> None:
    with pytest.raises(ValidationError):
        VirtualMemoryConfig(page_size_bytes=3000)  # not power of 2
    with pytest.raises(ValidationError):
        VirtualMemoryConfig(physical_frames=1)  # below min 2


def test_page_offset_preserved_and_tlb_hit_miss() -> None:
    # Page size 4096 (offset = 0x3A8). First access to page 1 => TLB miss + Page Fault.
    # Second access to same page 1 with different offset (0x7F0) => TLB HIT + offset preserved!
    trace = [
        _vm_op(0x0000_13A8, MemoryOperation.READ, step=0),
        _vm_op(0x0000_17F0, MemoryOperation.READ, step=1),
    ]
    cfg = VirtualMemoryConfig(
        page_size_bytes=4096,
        physical_frames=8,
        tlb_entries=4,
        tlb_hit_cycles=1,
        page_table_walk_cycles=25,
        page_fault_penalty_cycles=5000,
    )
    sim = VirtualMemorySimulator(cfg)
    outcome = sim.simulate(trace)

    assert outcome.result.total_translations == 2
    assert outcome.result.tlb_misses == 1
    assert outcome.result.tlb_hits == 1
    assert outcome.result.page_faults == 1
    assert outcome.result.tlb_hit_ratio == pytest.approx(0.5)

    paddr0 = outcome.physical_addresses[0]
    paddr1 = outcome.physical_addresses[1]
    assert (paddr0 & 0xFFF) == 0x3A8
    assert (paddr1 & 0xFFF) == 0x7F0
    assert (paddr0 >> 12) == (paddr1 >> 12)  # mapped to same physical frame


def test_fifo_vs_lru_page_replacement_reference_string() -> None:
    # Classic 3-frame page reference string: 1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5
    # With 3 frames:
    # - FIFO page faults = 9
    # - LRU page faults: 1,2,3,4(evict 1)->4 faults; 1(evict 2)->5; 2(evict 3)->6; 5(evict 4)->7;
    #   1(hit), 2(hit), 3(evict 5)->8; 4(evict 1)->9; 5(evict 2)->10 faults!
    pages = [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5]
    trace = [_vm_op(p * 4096 + 0x10, step=i) for i, p in enumerate(pages)]

    fifo_cfg = VirtualMemoryConfig(
        page_size_bytes=4096,
        physical_frames=3,
        tlb_entries=8,
        replacement_policy=PageReplacementPolicy.FIFO,
    )
    lru_cfg = VirtualMemoryConfig(
        page_size_bytes=4096,
        physical_frames=3,
        tlb_entries=8,
        replacement_policy=PageReplacementPolicy.LRU,
    )

    fifo_res = VirtualMemorySimulator(fifo_cfg).simulate(trace).result
    lru_res = VirtualMemorySimulator(lru_cfg).simulate(trace).result

    assert fifo_res.page_faults == 9
    assert lru_res.page_faults == 10
    assert fifo_res.frame_evictions == 6
    assert lru_res.frame_evictions == 7


def test_tlb_replacement_and_dirty_eviction() -> None:
    # 4 physical frames, only 2 TLB entries!
    # Access pages 1(W), 2(R), 3(R) -> all stay in RAM (no page faults after cold),
    # then access page 1 again -> TLB miss (evicted from 2-entry TLB) + Page Table HIT (no page fault!).
    # Then access 4(R) and 5(R) -> evicts dirty page 1 from physical frame -> dirty_evictions == 1.
    trace = [
        _vm_op(0x1000, MemoryOperation.WRITE, step=0),
        _vm_op(0x2000, MemoryOperation.READ, step=1),
        _vm_op(0x3000, MemoryOperation.READ, step=2),
        _vm_op(0x1000, MemoryOperation.READ, step=3),
        _vm_op(0x4000, MemoryOperation.READ, step=4),
        _vm_op(0x5000, MemoryOperation.READ, step=5),
    ]
    cfg = VirtualMemoryConfig(
        page_size_bytes=4096,
        physical_frames=4,
        tlb_entries=2,
        replacement_policy=PageReplacementPolicy.FIFO,
        tlb_replacement_policy=PageReplacementPolicy.FIFO,
        tlb_hit_cycles=1,
        page_table_walk_cycles=25,
        page_fault_penalty_cycles=1000,
    )
    res = VirtualMemorySimulator(cfg).simulate(trace).result
    assert res.page_faults == 5  # pages 1,2,3,4,5; step 3 was PT hit!
    assert res.page_table_hits == 1
    assert res.tlb_misses == 6
    assert res.dirty_evictions == 1
    # Total VM stall = 6*25 (TLB misses/PT walks; step 0,1,2,4,5 also pay 1000 fault penalty) + 1*1
    assert res.avg_translation_cycles > 25.0


def test_vm_strict_32bit_boundary_and_validation() -> None:
    # Base VA = 0 and max 32-bit VA = 0xFFFFFFFF must translate preserving page offset
    boundary_cfg = VirtualMemoryConfig(page_size_bytes=4096, physical_frames=8, tlb_entries=4)
    out = VirtualMemorySimulator(boundary_cfg).simulate([
        _vm_op(0x0000_0000, MemoryOperation.READ, step=0),
        _vm_op(0xFFFF_FFFF, MemoryOperation.READ, step=1),
    ])
    assert out.offset_preserved_all is True
    assert (out.physical_addresses[0] & 0xFFF) == 0x000
    assert (out.physical_addresses[1] & 0xFFF) == 0xFFF
    assert out.physical_addresses[1] <= 0xFFFF_FFFF

    # Reject negative and >32-bit virtual addresses
    bad_neg = MemoryAccessOp.model_construct(
        step=0, thread_id=0, booking_id="B0", hub_code="NDLS",
        op=MemoryOperation.READ, virtual_address=-1, virtual_address_hex="-0x1",
        size_bytes=8, region="test",
    )
    bad_hi = MemoryAccessOp.model_construct(
        step=0, thread_id=0, booking_id="B0", hub_code="NDLS",
        op=MemoryOperation.READ, virtual_address=0x1_0000_1000, virtual_address_hex="0x100001000",
        size_bytes=8, region="test",
    )
    with pytest.raises(ValueError):
        VirtualMemorySimulator(boundary_cfg).simulate([bad_neg])
    with pytest.raises(ValueError):
        VirtualMemorySimulator(boundary_cfg).simulate([bad_hi])


def test_vm_page_fault_io_storage_integration_and_legacy_static_mode() -> None:
    from app.schemas.common import IOMode
    from app.schemas.coa import IOSimulationConfig
    from app.simulator.io_controller.simulator import IOControllerSimulator

    # Two distinct pages -> 2 page faults, plus 1 repeat -> 1 TLB hit
    trace = [
        _vm_op(0x1000, MemoryOperation.READ, step=0),
        _vm_op(0x2000, MemoryOperation.READ, step=1),
        _vm_op(0x1000, MemoryOperation.READ, step=2),
    ]

    # Legacy static penalty mode
    static_cfg = VirtualMemoryConfig(
        page_size_bytes=4096,
        physical_frames=4,
        tlb_entries=4,
        tlb_hit_cycles=1,
        page_table_walk_cycles=25,
        page_fault_penalty_cycles=5000,
        use_io_storage_model=False,
    )
    static_res = VirtualMemorySimulator(static_cfg).simulate(trace).result
    assert static_res.storage_model_enabled is False
    assert static_res.page_fault_storage_transfers == 0
    assert static_res.page_fault_storage_elapsed_cycles == 0
    assert static_res.total_vm_stall_cycles == 3 * 1 + 2 * 25 + 2 * 5000

    # Secondary-storage I/O mode (DMA Cycle Stealing for 4096 B page = 102,700 elapsed, 300 CPU busy)
    dma_cfg = VirtualMemoryConfig(
        page_size_bytes=4096,
        physical_frames=4,
        tlb_entries=4,
        tlb_hit_cycles=1,
        page_table_walk_cycles=25,
        page_fault_penalty_cycles=5000,  # MUST NOT be added when use_io_storage_model=True!
        use_io_storage_model=True,
        page_fault_io_mode=IOMode.DMA_CYCLE_STEALING,
    )
    io_ref = IOControllerSimulator(IOSimulationConfig(transfer_size_bytes=4096)).simulate_mode(
        IOMode.DMA_CYCLE_STEALING
    )
    dma_res = VirtualMemorySimulator(dma_cfg).simulate(trace).result

    assert dma_res.storage_model_enabled is True
    assert dma_res.storage_io_mode == IOMode.DMA_CYCLE_STEALING
    assert dma_res.page_fault_storage_transfers == 2
    assert dma_res.page_fault_storage_elapsed_cycles == 2 * io_ref.total_transfer_cycles
    assert dma_res.page_fault_storage_cpu_busy_cycles == 2 * io_ref.cpu_busy_cycles
    assert dma_res.tlb_lookup_cycles == 3 * 1
    assert dma_res.page_table_walk_cycles_total == 2 * 25
    assert dma_res.total_vm_stall_cycles == (
        dma_res.tlb_lookup_cycles + dma_res.page_table_walk_cycles_total + dma_res.page_fault_storage_elapsed_cycles
    )


def test_validate_physical_frame_bounds() -> None:
    from app.simulator.virtual_memory.simulator import validate_physical_frame

    assert validate_physical_frame(0, 8) == 0
    assert validate_physical_frame(7, 8) == 7
    with pytest.raises(ValueError):
        validate_physical_frame(-1, 8)
    with pytest.raises(ValueError):
        validate_physical_frame(8, 8)
