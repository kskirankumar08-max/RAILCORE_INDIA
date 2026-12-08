from collections import OrderedDict, deque
from dataclasses import dataclass
from typing import Sequence

from app.schemas.coa import (
    IOSimulationConfig,
    PageReplacementEvent,
    PageTableEntrySnapshot,
    PhysicalFrameSnapshot,
    TLBEntrySnapshot,
    VirtualMemoryConfig,
    VirtualMemoryResult,
    VMTranslationStep,
)
from app.schemas.common import MemoryOperation, PageReplacementPolicy
from app.schemas.workload import MemoryAccessOp
from app.simulator.cache.simulator import validate_address_32bit
from app.simulator.io_controller.simulator import IOControllerSimulator


def validate_physical_frame(pfn: int, physical_frames: int) -> int:
    """Validate that a physical frame number lies within [0, physical_frames - 1]."""
    if pfn < 0 or pfn >= physical_frames:
        raise ValueError(
            f"Physical frame number {pfn} is out of bounds for {physical_frames} frames "
            f"[0, {physical_frames - 1}]."
        )
    return pfn


@dataclass(slots=True)
class VirtualMemoryOutcome:
    """Complete virtual memory simulation output including translated physical addresses."""

    result: VirtualMemoryResult
    physical_addresses: list[int]
    step_cycles: list[int]
    tlb_hits_per_step: list[bool]
    page_faults_per_step: list[bool]
    offset_preserved_all: bool


class VirtualMemorySimulator:
    """32-bit Paged Virtual Memory and TLB Simulator (FIFO & LRU)."""

    def __init__(self, config: VirtualMemoryConfig) -> None:
        self.config = config

    def simulate(
        self,
        trace: Sequence[MemoryAccessOp],
        *,
        trace_limit: int = 60,
        experiment_id: str | None = None,
    ) -> VirtualMemoryOutcome:
        offset_bits = self.config.page_size_bytes.bit_length() - 1
        offset_mask = (1 << offset_bits) - 1
        vpn_bits = 32 - offset_bits

        tlb: OrderedDict[int, int] = OrderedDict()
        resident_pages: OrderedDict[int, int] = OrderedDict()  # vpn -> pfn (ordered for FIFO/LRU)
        pfn_to_vpn: list[int | None] = [None] * self.config.physical_frames
        free_frames: deque[int] = deque(range(self.config.physical_frames))
        page_dirty: dict[int, bool] = {}

        tlb_hits = 0
        tlb_misses = 0
        page_table_hits = 0
        page_faults = 0
        frame_evictions = 0
        dirty_evictions = 0
        tlb_lookup_cycles = 0
        page_table_walk_cycles_total = 0
        page_fault_storage_transfers = 0
        page_fault_storage_elapsed_cycles = 0
        page_fault_storage_cpu_busy_cycles = 0
        page_fault_storage_bus_contention_cycles = 0
        total_cycles = 0

        storage_mode_enabled = self.config.use_io_storage_model
        storage_metrics = None
        if storage_mode_enabled:
            io_cfg = (
                self.config.io_timing.model_copy(
                    update={"transfer_size_bytes": self.config.page_size_bytes}
                )
                if self.config.io_timing is not None
                else IOSimulationConfig(transfer_size_bytes=self.config.page_size_bytes)
            )
            storage_metrics = IOControllerSimulator(io_cfg).simulate_mode(
                self.config.page_fault_io_mode
            )

        physical_addresses: list[int] = []
        step_cycles: list[int] = []
        tlb_hits_per_step: list[bool] = []
        page_faults_per_step: list[bool] = []
        trace_sample: list[VMTranslationStep] = []
        replacement_history: list[PageReplacementEvent] = []
        offset_preserved_all = True

        for idx, op_record in enumerate(trace):
            vaddr = validate_address_32bit(op_record.virtual_address, "virtual_address")
            vpn = vaddr >> offset_bits
            offset = vaddr & offset_mask
            is_write = op_record.op == MemoryOperation.WRITE

            is_tlb_hit = False
            is_page_fault = False
            tlb_lookup_cycles += self.config.tlb_hit_cycles

            if vpn in tlb:
                is_tlb_hit = True
                tlb_hits += 1
                pfn = validate_physical_frame(tlb[vpn], self.config.physical_frames)
                if self.config.tlb_replacement_policy == PageReplacementPolicy.LRU:
                    tlb.move_to_end(vpn)
                if self.config.replacement_policy == PageReplacementPolicy.LRU and vpn in resident_pages:
                    resident_pages.move_to_end(vpn)
                if is_write:
                    page_dirty[vpn] = True
                cycles = self.config.tlb_hit_cycles
            else:
                tlb_misses += 1
                page_table_walk_cycles_total += self.config.page_table_walk_cycles
                if vpn in resident_pages:
                    # Page Table Hit
                    page_table_hits += 1
                    pfn = validate_physical_frame(resident_pages[vpn], self.config.physical_frames)
                    if self.config.replacement_policy == PageReplacementPolicy.LRU:
                        resident_pages.move_to_end(vpn)
                    if is_write:
                        page_dirty[vpn] = True
                    cycles = self.config.tlb_hit_cycles + self.config.page_table_walk_cycles
                else:
                    # Page Fault
                    is_page_fault = True
                    page_faults += 1
                    evicted_vpn: int | None = None
                    dirty_wb = False

                    if free_frames:
                        pfn = free_frames.popleft()
                    else:
                        frame_evictions += 1
                        evicted_vpn, pfn = resident_pages.popitem(last=False)
                        dirty_wb = page_dirty.pop(evicted_vpn, False)
                        if dirty_wb:
                            dirty_evictions += 1
                        # Shoot down evicted VPN from TLB to preserve coherence
                        tlb.pop(evicted_vpn, None)

                    pfn = validate_physical_frame(pfn, self.config.physical_frames)
                    resident_pages[vpn] = pfn
                    pfn_to_vpn[pfn] = vpn
                    page_dirty[vpn] = is_write

                    if len(replacement_history) < 200:
                        replacement_history.append(
                            PageReplacementEvent(
                                step=op_record.step,
                                loaded_vpn_hex=f"0x{vpn:05X}",
                                evicted_vpn_hex=f"0x{evicted_vpn:05X}" if evicted_vpn is not None else None,
                                pfn=pfn,
                                dirty_writeback=dirty_wb,
                            )
                        )

                    if storage_metrics is not None:
                        page_fault_storage_transfers += 1
                        page_fault_storage_elapsed_cycles += storage_metrics.total_transfer_cycles
                        page_fault_storage_cpu_busy_cycles += storage_metrics.cpu_busy_cycles
                        page_fault_storage_bus_contention_cycles += storage_metrics.bus_contention_cycles
                        fault_penalty_cycles = storage_metrics.total_transfer_cycles
                    else:
                        fault_penalty_cycles = self.config.page_fault_penalty_cycles

                    cycles = (
                        self.config.tlb_hit_cycles
                        + self.config.page_table_walk_cycles
                        + fault_penalty_cycles
                    )

                # Insert/update TLB
                if vpn in tlb:
                    tlb.move_to_end(vpn)
                else:
                    if len(tlb) >= self.config.tlb_entries:
                        tlb.popitem(last=False)
                    tlb[vpn] = pfn

            paddr = validate_address_32bit((pfn << offset_bits) | offset, "physical_address")
            if (paddr & offset_mask) != offset:
                offset_preserved_all = False

            physical_addresses.append(paddr)
            step_cycles.append(cycles)
            tlb_hits_per_step.append(is_tlb_hit)
            page_faults_per_step.append(is_page_fault)
            total_cycles += cycles

            if idx < trace_limit:
                trace_sample.append(
                    VMTranslationStep(
                        step=op_record.step,
                        op=op_record.op.value,
                        virtual_address_hex=f"0x{vaddr:08X}",
                        vpn_hex=f"0x{vpn:05X}",
                        offset_hex=f"0x{offset:03X}",
                        tlb_hit=is_tlb_hit,
                        page_fault=is_page_fault,
                        pfn=pfn,
                        physical_address_hex=f"0x{paddr:08X}",
                        translation_cycles=cycles,
                    )
                )

        total_translations = len(trace)
        tlb_hit_ratio = (tlb_hits / total_translations) if total_translations > 0 else 0.0
        tlb_miss_ratio = (tlb_misses / total_translations) if total_translations > 0 else 0.0
        page_fault_rate = (page_faults / total_translations) if total_translations > 0 else 0.0
        avg_translation_cycles = (total_cycles / total_translations) if total_translations > 0 else 0.0

        tlb_snapshot = [
            TLBEntrySnapshot(
                vpn=vpn_key,
                vpn_hex=f"0x{vpn_key:05X}",
                pfn=pfn_val,
                dirty=page_dirty.get(vpn_key, False),
            )
            for vpn_key, pfn_val in tlb.items()
        ]

        page_table_snapshot = [
            PageTableEntrySnapshot(
                vpn=vpn_key,
                vpn_hex=f"0x{vpn_key:05X}",
                pfn=pfn_val,
                valid=True,
                dirty=page_dirty.get(vpn_key, False),
            )
            for vpn_key, pfn_val in list(resident_pages.items())[:64]
        ]

        frame_table_snapshot = [
            PhysicalFrameSnapshot(
                pfn=frame_idx,
                vpn=vpn_holder,
                occupied=vpn_holder is not None,
                dirty=page_dirty.get(vpn_holder, False) if vpn_holder is not None else False,
            )
            for frame_idx, vpn_holder in enumerate(pfn_to_vpn[:64])
        ]

        result = VirtualMemoryResult(
            experiment_id=experiment_id,
            total_translations=total_translations,
            tlb_hits=tlb_hits,
            tlb_misses=tlb_misses,
            tlb_hit_ratio=round(tlb_hit_ratio, 6),
            tlb_miss_ratio=round(tlb_miss_ratio, 6),
            page_table_hits=page_table_hits,
            page_faults=page_faults,
            page_fault_rate=round(page_fault_rate, 6),
            frame_evictions=frame_evictions,
            dirty_evictions=dirty_evictions,
            avg_translation_cycles=round(avg_translation_cycles, 4),
            effective_access_time_cycles=round(avg_translation_cycles, 4),
            total_vm_stall_cycles=total_cycles,
            tlb_lookup_cycles=tlb_lookup_cycles,
            page_table_walk_cycles_total=page_table_walk_cycles_total,
            storage_model_enabled=storage_mode_enabled,
            storage_io_mode=self.config.page_fault_io_mode if storage_mode_enabled else None,
            page_fault_storage_transfers=page_fault_storage_transfers,
            page_fault_storage_elapsed_cycles=page_fault_storage_elapsed_cycles,
            page_fault_storage_cpu_busy_cycles=page_fault_storage_cpu_busy_cycles,
            page_fault_storage_bus_contention_cycles=page_fault_storage_bus_contention_cycles,
            offset_bits=offset_bits,
            vpn_bits=vpn_bits,
            tlb_snapshot=tlb_snapshot,
            page_table_snapshot=page_table_snapshot,
            frame_table_snapshot=frame_table_snapshot,
            translation_trace_sample=trace_sample,
            replacement_history=replacement_history,
            timing_assumptions={
                "tlb_hit_cycles": self.config.tlb_hit_cycles,
                "page_table_walk_cycles": self.config.page_table_walk_cycles,
                "page_fault_penalty_cycles": (
                    storage_metrics.total_transfer_cycles
                    if storage_metrics is not None
                    else self.config.page_fault_penalty_cycles
                ),
                "storage_model_enabled": storage_mode_enabled,
                "storage_io_mode": (
                    self.config.page_fault_io_mode.value if storage_mode_enabled else None
                ),
                "storage_transfer_bytes_per_fault": self.config.page_size_bytes,
                "tlb_replacement_policy": self.config.tlb_replacement_policy.value,
                "page_replacement_policy": self.config.replacement_policy.value,
                "scope_note": (
                    "Accounts for address translation and simulated secondary-storage page-fault I/O transfers via IOControllerSimulator; data cache/RAM latency is billed separately by CacheHierarchySimulator to avoid double-counting."
                    if storage_mode_enabled
                    else "Accounts strictly for address translation & static paging penalties; data cache/RAM latency is billed separately by CacheHierarchySimulator to avoid double-counting."
                ),
            },
        )

        return VirtualMemoryOutcome(
            result=result,
            physical_addresses=physical_addresses,
            step_cycles=step_cycles,
            tlb_hits_per_step=tlb_hits_per_step,
            page_faults_per_step=page_faults_per_step,
            offset_preserved_all=offset_preserved_all,
        )
