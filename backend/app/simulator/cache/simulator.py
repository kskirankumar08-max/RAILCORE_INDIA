from collections import OrderedDict
from dataclasses import dataclass
import random
from typing import Sequence

from app.schemas.coa import (
    CacheConfig,
    CacheLevelConfig,
    CacheLevelStats,
    CacheSimulationResult,
    CacheTraceStep,
)
from app.schemas.common import (
    MappingPolicy,
    MemoryOperation,
    ReplacementPolicy,
    WritePolicy,
)
from app.schemas.workload import MemoryAccessOp


MAX_ADDR_32BIT = 0xFFFF_FFFF


def validate_address_32bit(address: int, label: str = "address") -> int:
    """Validate that an integer address lies strictly within [0x00000000, 0xFFFFFFFF]."""
    if isinstance(address, bool) or not isinstance(address, int):
        raise ValueError(f"{label} must be an integer within [0x00000000, 0xFFFFFFFF]")
    if address < 0 or address > MAX_ADDR_32BIT:
        raise ValueError(f"{label} 0x{address:X} is out of 32-bit range [0x00000000, 0xFFFFFFFF]")
    return address


@dataclass(frozen=True, slots=True)
class AddressDecomposition:
    """32-bit address breakdown into TAG, SET INDEX, and BLOCK OFFSET."""

    address: int
    tag: int
    set_index: int
    offset: int
    tag_bits: int
    index_bits: int
    offset_bits: int
    num_blocks: int
    num_sets: int
    associativity: int


def decompose_address(address: int, cfg: CacheLevelConfig) -> AddressDecomposition:
    """Decompose a validated 32-bit address into Tag, Set Index, and Block Offset."""
    addr32 = validate_address_32bit(address, "address")
    num_blocks = (cfg.size_kb * 1024) // cfg.block_size_bytes
    if cfg.mapping_policy == MappingPolicy.DIRECT_MAPPED:
        assoc = 1
    elif cfg.mapping_policy == MappingPolicy.FULLY_ASSOCIATIVE:
        assoc = num_blocks
    else:
        assoc = cfg.associativity

    num_sets = max(1, num_blocks // assoc)
    offset_bits = cfg.block_size_bytes.bit_length() - 1
    index_bits = num_sets.bit_length() - 1
    tag_bits = 32 - index_bits - offset_bits

    offset = addr32 & ((1 << offset_bits) - 1) if offset_bits > 0 else 0
    set_index = (addr32 >> offset_bits) & ((1 << index_bits) - 1) if index_bits > 0 else 0
    tag = addr32 >> (offset_bits + index_bits)

    return AddressDecomposition(
        address=addr32,
        tag=tag,
        set_index=set_index,
        offset=offset,
        tag_bits=tag_bits,
        index_bits=index_bits,
        offset_bits=offset_bits,
        num_blocks=num_blocks,
        num_sets=num_sets,
        associativity=assoc,
    )


class _CacheLevelEngine:
    """Internal single-level cache simulator using OrderedDict sets."""

    def __init__(self, cfg: CacheLevelConfig, rng: random.Random) -> None:
        self.cfg = cfg
        self.rng = rng
        sample_geom = decompose_address(0, cfg)
        self.num_blocks = sample_geom.num_blocks
        self.num_sets = sample_geom.num_sets
        self.assoc = sample_geom.associativity
        self.offset_bits = sample_geom.offset_bits
        self.index_bits = sample_geom.index_bits
        self.tag_bits = sample_geom.tag_bits
        self.index_mask = (1 << self.index_bits) - 1 if self.index_bits > 0 else 0
        self.offset_mask = (1 << self.offset_bits) - 1 if self.offset_bits > 0 else 0

        self.sets: list[OrderedDict[int, bool]] = [OrderedDict() for _ in range(self.num_sets)]
        self.hits = 0
        self.misses = 0
        self.evictions = 0
        self.write_backs = 0
        self.write_through_writes = 0

    def decode(self, address: int) -> tuple[int, int, int]:
        addr32 = validate_address_32bit(address, "address")
        offset = addr32 & self.offset_mask
        set_index = (addr32 >> self.offset_bits) & self.index_mask if self.index_bits > 0 else 0
        tag = addr32 >> (self.offset_bits + self.index_bits)
        return tag, set_index, offset

    def access(self, address: int, is_write: bool) -> tuple[bool, bool, int | None]:
        """
        Probe this cache level for (address, is_write).
        Returns: (is_hit, write_back_occurred, evicted_block_base_address).
        """
        tag, set_index, _ = self.decode(address)
        cache_set = self.sets[set_index]

        if tag in cache_set:
            self.hits += 1
            if self.cfg.replacement_policy == ReplacementPolicy.LRU:
                cache_set.move_to_end(tag)
            if is_write:
                if self.cfg.write_policy == WritePolicy.WRITE_BACK:
                    cache_set[tag] = True
                else:
                    self.write_through_writes += 1
            return True, False, None

        # Miss: allocate block (write-allocate for both read and write)
        self.misses += 1
        wb_occurred = False
        evicted_addr: int | None = None

        if len(cache_set) >= self.assoc:
            self.evictions += 1
            if self.cfg.replacement_policy == ReplacementPolicy.RANDOM:
                victim_idx = self.rng.randrange(len(cache_set))
                victim_tag = list(cache_set.keys())[victim_idx]
                victim_dirty = cache_set.pop(victim_tag)
            else:
                victim_tag, victim_dirty = cache_set.popitem(last=False)

            if victim_dirty and self.cfg.write_policy == WritePolicy.WRITE_BACK:
                self.write_backs += 1
                wb_occurred = True
                evicted_addr = (victim_tag << (self.index_bits + self.offset_bits)) | (
                    set_index << self.offset_bits
                )

        dirty_on_fill = is_write and self.cfg.write_policy == WritePolicy.WRITE_BACK
        if is_write and self.cfg.write_policy == WritePolicy.WRITE_THROUGH:
            self.write_through_writes += 1
        cache_set[tag] = dirty_on_fill
        return False, wb_occurred, evicted_addr

    def invalidate_block(self, address: int) -> tuple[bool, bool]:
        """
        Remove a cached block if present (used for cross-core write invalidation).
        Returns: (was_present, was_dirty).
        """
        tag, set_index, _ = self.decode(address)
        cache_set = self.sets[set_index]
        if tag in cache_set:
            was_dirty = bool(cache_set.pop(tag))
            return True, was_dirty
        return False, False


@dataclass(slots=True)
class MulticoreCoreMetrics:
    core_id: int
    memory_accesses: int
    l1_hits: int
    l1_misses: int
    l1_evictions: int
    l1_write_backs: int
    coherence_invalidations: int
    coherence_dirty_writebacks: int
    shared_l2_contention_cycles: int
    memory_stall_cycles: int


@dataclass(slots=True)
class MulticoreCacheOutcome:
    per_core: list[MulticoreCoreMetrics]
    l2_hits: int
    l2_misses: int
    l2_hit_ratio: float
    ram_accesses: int
    total_coherence_invalidations: int
    total_coherence_dirty_writebacks: int
    amat_cycles: float


class CacheHierarchySimulator:
    """Two-level (L1 + L2 + RAM) cache hierarchy simulator."""

    def __init__(self, config: CacheConfig) -> None:
        self.config = config

    def simulate(
        self,
        trace: Sequence[MemoryAccessOp],
        *,
        physical_addresses: Sequence[int] | None = None,
        trace_limit: int = 60,
        experiment_id: str | None = None,
    ) -> CacheSimulationResult:
        """Execute the trace through L1 -> L2 -> RAM and compute AMAT, CPI, and stats."""
        if physical_addresses is not None:
            if len(physical_addresses) != len(trace):
                raise ValueError("physical_addresses length must match trace length")
            for paddr in physical_addresses:
                validate_address_32bit(paddr, "physical_address")

        rng = random.Random(self.config.random_seed)
        l2 = _CacheLevelEngine(self.config.l2, rng)
        l1_shared = None if self.config.private_l1_per_thread else _CacheLevelEngine(self.config.l1, rng)
        l1_per_thread: dict[int, _CacheLevelEngine] = {}

        t_l1 = self.config.l1.hit_latency_cycles
        t_l2 = self.config.l2.hit_latency_cycles
        t_ram = self.config.ram_latency_cycles

        ram_accesses = 0
        total_stall_cycles = 0
        trace_sample: list[CacheTraceStep] = []

        for idx, op_record in enumerate(trace):
            vaddr = validate_address_32bit(op_record.virtual_address, "virtual_address")
            addr = physical_addresses[idx] if physical_addresses is not None else vaddr
            is_write = op_record.op == MemoryOperation.WRITE

            if self.config.private_l1_per_thread:
                l1 = l1_per_thread.get(op_record.thread_id)
                if l1 is None:
                    l1 = _CacheLevelEngine(self.config.l1, rng)
                    l1_per_thread[op_record.thread_id] = l1
            else:
                assert l1_shared is not None
                l1 = l1_shared

            tag, set_index, offset = l1.decode(addr)
            l1_hit, l1_wb, _ = l1.access(addr, is_write=is_write)

            l2_hit = False
            ram_hit = False
            l2_wb = False
            access_cycles = t_l1

            # Write-through on L1 propagates write traffic to L2
            if l1_hit:
                if is_write and self.config.l1.write_policy == WritePolicy.WRITE_THROUGH:
                    l2_hit, l2_wb, _ = l2.access(addr, is_write=True)
                    access_cycles += t_l2
                    if not l2_hit:
                        ram_accesses += 1
                        access_cycles += t_ram
                    elif self.config.l2.write_policy == WritePolicy.WRITE_THROUGH:
                        ram_accesses += 1
                        access_cycles += t_ram
            else:
                # L1 miss -> probe L2
                l2_hit, l2_wb, _ = l2.access(addr, is_write=(is_write and self.config.l1.write_policy == WritePolicy.WRITE_THROUGH))
                access_cycles += t_l2
                if not l2_hit:
                    ram_accesses += 1
                    ram_hit = True
                    access_cycles += t_ram
                elif is_write and self.config.l1.write_policy == WritePolicy.WRITE_THROUGH and self.config.l2.write_policy == WritePolicy.WRITE_THROUGH:
                    ram_accesses += 1
                    ram_hit = True
                    access_cycles += t_ram

            # Dirty eviction write-backs propagate downward
            if l1_wb:
                access_cycles += t_l2
            if l2_wb:
                ram_accesses += 1
                access_cycles += t_ram

            total_stall_cycles += access_cycles

            if idx < trace_limit:
                trace_sample.append(
                    CacheTraceStep(
                        step=op_record.step,
                        thread_id=op_record.thread_id,
                        op=op_record.op.value,
                        address=addr & 0xFFFF_FFFF,
                        address_hex=f"0x{addr & 0xFFFF_FFFF:08X}",
                        tag_hex=f"0x{tag:X}",
                        set_index=set_index,
                        offset=offset,
                        l1_hit=l1_hit,
                        l2_hit=l2_hit,
                        ram_access=ram_hit,
                        write_back_l1=l1_wb,
                        write_back_l2=l2_wb,
                        access_cycles=access_cycles,
                    )
                )

        # Aggregate L1 statistics (across private cores if private_l1_per_thread=True)
        l1_engines = list(l1_per_thread.values()) if self.config.private_l1_per_thread else ([l1_shared] if l1_shared else [])
        if not l1_engines:
            l1_engines = [_CacheLevelEngine(self.config.l1, rng)]

        l1_hits = sum(e.hits for e in l1_engines)
        l1_misses = sum(e.misses for e in l1_engines)
        l1_evictions = sum(e.evictions for e in l1_engines)
        l1_write_backs = sum(e.write_backs for e in l1_engines)
        l1_wt_writes = sum(e.write_through_writes for e in l1_engines)
        l1_ref = l1_engines[0]

        total_accesses = len(trace)
        l1_hit_ratio = (l1_hits / total_accesses) if total_accesses > 0 else 0.0
        l1_miss_ratio = (l1_misses / total_accesses) if total_accesses > 0 else 0.0

        l2_total = l2.hits + l2.misses
        l2_hit_ratio = (l2.hits / l2_total) if l2_total > 0 else 0.0
        l2_local_miss_ratio = (l2.misses / l2_total) if l2_total > 0 else 0.0

        # Multi-level AMAT = HitTime(L1) + MissRate(L1) * [HitTime(L2) + MissRate(L2_local) * RAM_Penalty]
        amat_cycles = t_l1 + l1_miss_ratio * (t_l2 + l2_local_miss_ratio * t_ram)

        # CPI = BaseCPI + (Memory accesses per instruction) * (AMAT - HitTime(L1))
        estimated_cpi = self.config.base_cpi + self.config.mem_accesses_per_instruction * max(
            0.0, amat_cycles - t_l1
        )
        est_instructions = (
            total_accesses / self.config.mem_accesses_per_instruction
            if total_accesses > 0
            else 0.0
        )
        total_execution_cycles = round(est_instructions * estimated_cpi)

        l1_stats = CacheLevelStats(
            level="L1",
            hits=l1_hits,
            misses=l1_misses,
            hit_ratio=round(l1_hit_ratio, 6),
            miss_ratio=round(l1_miss_ratio, 6),
            evictions=l1_evictions,
            write_backs=l1_write_backs,
            write_through_writes=l1_wt_writes,
            num_blocks=l1_ref.num_blocks,
            num_sets=l1_ref.num_sets,
            offset_bits=l1_ref.offset_bits,
            index_bits=l1_ref.index_bits,
            tag_bits=l1_ref.tag_bits,
        )
        l2_stats = CacheLevelStats(
            level="L2",
            hits=l2.hits,
            misses=l2.misses,
            hit_ratio=round(l2_hit_ratio, 6),
            miss_ratio=round(l2_local_miss_ratio, 6),
            evictions=l2.evictions,
            write_backs=l2.write_backs,
            write_through_writes=l2.write_through_writes,
            num_blocks=l2.num_blocks,
            num_sets=l2.num_sets,
            offset_bits=l2.offset_bits,
            index_bits=l2.index_bits,
            tag_bits=l2.tag_bits,
        )

        return CacheSimulationResult(
            experiment_id=experiment_id,
            l1=l1_stats,
            l2=l2_stats,
            l2_local_miss_ratio=round(l2_local_miss_ratio, 6),
            ram_accesses=ram_accesses,
            total_accesses=total_accesses,
            total_stall_cycles=total_stall_cycles,
            amat_cycles=round(amat_cycles, 4),
            estimated_cpi=round(estimated_cpi, 4),
            total_execution_cycles=total_execution_cycles,
            private_l1_per_thread=self.config.private_l1_per_thread,
            trace_sample=trace_sample,
            timing_assumptions={
                "l1_hit_time_cycles": t_l1,
                "l2_hit_time_cycles": t_l2,
                "ram_penalty_cycles": t_ram,
                "base_cpi": self.config.base_cpi,
                "mem_accesses_per_instruction": self.config.mem_accesses_per_instruction,
                "amat_formula": "AMAT = HitTime(L1) + MissRate(L1) * (HitTime(L2) + MissRate(L2) * MissPenalty(L2))",
                "cpi_formula": "CPI = BaseCPI + (MemAccessesPerInst) * (AMAT - HitTime(L1))",
                "model": "Serial hierarchical lookup; write-allocate on miss; dirty write-backs billed on eviction.",
            },
        )

    def simulate_multicore(
        self,
        trace: Sequence[MemoryAccessOp],
        *,
        num_cores: int,
        coherence_penalty_cycles: int = 18,
    ) -> MulticoreCacheOutcome:
        """
        Simulate N cores with independent private L1 caches sharing a single L2 cache and RAM.

        Simplified coherence & arbitration model:
        - Bookings are distributed round-robin across cores and interleaved deterministically.
        - Shared L2 port arbitration rotates round-robin each round ((round_idx + offset) % num_cores)
          so no single core is permanently favored.
        - On write, matching lines in peer private L1 caches are invalidated (snoop write-invalidate).
          If an invalidated peer L1 line is dirty under write-back L1, its modified block is flushed
          to shared L2 before invalidation (counted in coherence_dirty_writebacks, separate from
          capacity/conflict eviction l1_write_backs). Full MESI state transitions (E/S/O) are not modelled.
        """
        if num_cores < 1:
            raise ValueError("num_cores must be >= 1")

        rng_shared = random.Random(self.config.random_seed)
        l2 = _CacheLevelEngine(self.config.l2, rng_shared)
        l1_cores = [
            _CacheLevelEngine(self.config.l1, random.Random(self.config.random_seed + c + 1))
            for c in range(num_cores)
        ]

        t_l1 = self.config.l1.hit_latency_cycles
        t_l2 = self.config.l2.hit_latency_cycles
        t_ram = self.config.ram_latency_cycles

        # Assign each distinct booking deterministically to a core, then interleave across cores
        booking_to_core: dict[str, int] = {}
        core_queues: list[list[MemoryAccessOp]] = [[] for _ in range(num_cores)]
        for op_record in trace:
            cid = booking_to_core.get(op_record.booking_id)
            if cid is None:
                cid = len(booking_to_core) % num_cores
                booking_to_core[op_record.booking_id] = cid
            core_queues[cid].append(op_record)

        core_accesses = [0] * num_cores
        core_invalidations = [0] * num_cores
        core_coherence_dirty_wb = [0] * num_cores
        core_l2_contention = [0] * num_cores
        core_mem_cycles = [0] * num_cores
        ram_accesses = 0
        total_invalidations = 0
        total_coherence_dirty_wb = 0

        max_q_len = max((len(q) for q in core_queues), default=0)
        for round_idx in range(max_q_len):
            l2_ports_used_this_round = 0
            for offset in range(num_cores):
                cid = (round_idx + offset) % num_cores
                q = core_queues[cid]
                if round_idx >= len(q):
                    continue
                op_record = q[round_idx]
                addr = validate_address_32bit(op_record.virtual_address, "virtual_address")
                is_write = op_record.op == MemoryOperation.WRITE
                core_accesses[cid] += 1

                l1 = l1_cores[cid]
                l1_hit, l1_wb, _ = l1.access(addr, is_write=is_write)
                access_cycles = t_l1
                used_l2 = False

                # Snoop-based write-invalidate on peer private L1s before downstream L2 probe:
                # dirty peer lines flush to shared L2 so shared L2 never serves stale data.
                if is_write and num_cores > 1:
                    for peer_id in range(num_cores):
                        if peer_id == cid:
                            continue
                        was_present, was_dirty = l1_cores[peer_id].invalidate_block(addr)
                        if was_present:
                            core_invalidations[peer_id] += 1
                            total_invalidations += 1
                            access_cycles += coherence_penalty_cycles
                            if was_dirty and self.config.l1.write_policy == WritePolicy.WRITE_BACK:
                                core_coherence_dirty_wb[peer_id] += 1
                                total_coherence_dirty_wb += 1
                                wb_l2_hit, wb_l2_wb, _ = l2.access(addr, is_write=True)
                                access_cycles += t_l2
                                if not wb_l2_hit or self.config.l2.write_policy == WritePolicy.WRITE_THROUGH:
                                    ram_accesses += 1
                                    access_cycles += t_ram
                                if wb_l2_wb:
                                    ram_accesses += 1
                                    access_cycles += t_ram

                if l1_hit:
                    if is_write and self.config.l1.write_policy == WritePolicy.WRITE_THROUGH:
                        used_l2 = True
                        l2_ports_used_this_round += 1
                        l2_hit, l2_wb, _ = l2.access(addr, is_write=True)
                        access_cycles += t_l2
                        if not l2_hit or self.config.l2.write_policy == WritePolicy.WRITE_THROUGH:
                            ram_accesses += 1
                            access_cycles += t_ram
                        if l2_wb:
                            ram_accesses += 1
                            access_cycles += t_ram
                else:
                    used_l2 = True
                    l2_ports_used_this_round += 1
                    l2_hit, l2_wb, _ = l2.access(
                        addr,
                        is_write=(is_write and self.config.l1.write_policy == WritePolicy.WRITE_THROUGH),
                    )
                    access_cycles += t_l2
                    if not l2_hit:
                        ram_accesses += 1
                        access_cycles += t_ram
                    elif (
                        is_write
                        and self.config.l1.write_policy == WritePolicy.WRITE_THROUGH
                        and self.config.l2.write_policy == WritePolicy.WRITE_THROUGH
                    ):
                        ram_accesses += 1
                        access_cycles += t_ram
                    if l2_wb:
                        ram_accesses += 1
                        access_cycles += t_ram

                if l1_wb:
                    access_cycles += t_l2

                # Shared L2 contention penalty when multiple cores probe L2 in same interleaved cycle window
                if used_l2 and l2_ports_used_this_round > 1:
                    contention_cycles = 2 * (l2_ports_used_this_round - 1)
                    access_cycles += contention_cycles
                    core_l2_contention[cid] += contention_cycles

                core_mem_cycles[cid] += access_cycles

        total_hits = sum(e.hits for e in l1_cores)
        total_misses = sum(e.misses for e in l1_cores)
        total_ops = len(trace)
        l1_mr = (total_misses / total_ops) if total_ops > 0 else 0.0
        l2_total = l2.hits + l2.misses
        l2_hr = (l2.hits / l2_total) if l2_total > 0 else 0.0
        l2_mr = (l2.misses / l2_total) if l2_total > 0 else 0.0
        amat = t_l1 + l1_mr * (t_l2 + l2_mr * t_ram)

        per_core = [
            MulticoreCoreMetrics(
                core_id=cid,
                memory_accesses=core_accesses[cid],
                l1_hits=l1_cores[cid].hits,
                l1_misses=l1_cores[cid].misses,
                l1_evictions=l1_cores[cid].evictions,
                l1_write_backs=l1_cores[cid].write_backs,
                coherence_invalidations=core_invalidations[cid],
                coherence_dirty_writebacks=core_coherence_dirty_wb[cid],
                shared_l2_contention_cycles=core_l2_contention[cid],
                memory_stall_cycles=core_mem_cycles[cid],
            )
            for cid in range(num_cores)
        ]

        return MulticoreCacheOutcome(
            per_core=per_core,
            l2_hits=l2.hits,
            l2_misses=l2.misses,
            l2_hit_ratio=round(l2_hr, 6),
            ram_accesses=ram_accesses,
            total_coherence_invalidations=total_invalidations,
            total_coherence_dirty_writebacks=total_coherence_dirty_wb,
            amat_cycles=round(amat, 4),
        )
