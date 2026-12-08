from bisect import bisect_left
from collections import defaultdict
from dataclasses import dataclass
import hashlib
import random
import struct
from typing import Any

from app.schemas.common import MemoryOperation, WorkloadPattern
from app.schemas.workload import (
    BookingEvent,
    FareInput,
    HubWorkloadStat,
    IOTransferRequest,
    MemoryAccessOp,
    WorkloadConfig,
    WorkloadSummary,
    WorkloadTraceResponse,
)
from app.simulator.workload.topology import CORRIDOR_EDGES, HUB_NODES, TRAIN_PROFILES

_OP_HASH_STRUCT = struct.Struct("<QIQB")
_OP_WRITE_CODE = 1
_OP_READ_CODE = 0


def _hash_op_parts(
    hasher: Any,
    step: int,
    thread_id: int,
    hub_code_bytes: bytes,
    op_code: int,
    virtual_address: int,
) -> None:
    """Update SHA-256 hasher with compact binary-packed memory op fields for full-trace integrity."""
    hasher.update(_OP_HASH_STRUCT.pack(step, thread_id, virtual_address, op_code))
    hasher.update(hub_code_bytes)


def _hash_memory_op(hasher: Any, op: MemoryAccessOp) -> None:
    """Hash a single MemoryAccessOp deterministically into a SHA-256 digest."""
    _hash_op_parts(
        hasher,
        op.step,
        op.thread_id,
        op.hub_code.encode("ascii"),
        _OP_WRITE_CODE if op.op == MemoryOperation.WRITE else _OP_READ_CODE,
        op.virtual_address,
    )


_COACH_MULTIPLIERS: tuple[tuple[str, float], ...] = (
    ("1A", 2.40),
    ("2A", 1.75),
    ("3A", 1.30),
    ("CC", 1.45),
    ("SL", 0.65),
)

_TICKETING_OPS: tuple[str, ...] = (
    "seat_map_query",
    "pnr_enquiry",
    "ticket_booking",
    "fare_table_access",
    "refund_request",
)

_PEAK_OP_WEIGHTS: tuple[float, ...] = (0.40, 0.20, 0.25, 0.10, 0.05)
_NORMAL_OP_WEIGHTS: tuple[float, ...] = (0.28, 0.26, 0.22, 0.14, 0.10)


@dataclass(slots=True)
class GeneratedWorkloadBundle:
    """Full simulated trace bundle passed to COA hardware simulator modules."""

    response: WorkloadTraceResponse
    bookings: list[BookingEvent]
    memory_ops: list[MemoryAccessOp]
    fare_inputs: list[FareInput]
    io_requests: list[IOTransferRequest]


def _build_zipf_cdf(size: int, exponent: float) -> list[float]:
    """Build normalized cumulative distribution function for Zipf-like ranks 1..size."""
    weights = [1.0 / ((rank + 1) ** exponent) for rank in range(size)]
    total = sum(weights)
    cdf: list[float] = []
    running = 0.0
    for w in weights:
        running += w / total
        cdf.append(running)
    cdf[-1] = 1.0
    return cdf


class TicketingWorkloadGenerator:
    """Deterministic Indian Rail ticketing workload and memory-trace generator."""

    def generate(self, config: WorkloadConfig, experiment_id: str | None = None) -> WorkloadTraceResponse:
        """Generate a deterministic trace and return the API summary + preview slices."""
        bundle = self.generate_bundle(config, experiment_id=experiment_id)
        return bundle.response

    def generate_bundle(
        self, config: WorkloadConfig, experiment_id: str | None = None
    ) -> GeneratedWorkloadBundle:
        """Generate complete booking, memory, fare, and I/O traces for COA modules."""
        rng = random.Random(config.seed)

        hub_map = {h.code: h for h in HUB_NODES}
        if config.hub_filter:
            allowed_codes = [c.upper() for c in config.hub_filter if c.upper() in hub_map]
            active_hubs = [hub_map[c] for c in allowed_codes] if allowed_codes else list(HUB_NODES)
        else:
            active_hubs = list(HUB_NODES)

        active_hub_codes = {h.code for h in active_hubs}
        hub_weights = [h.weight for h in active_hubs]

        trains_by_hub: dict[str, list] = defaultdict(list)
        for train in TRAIN_PROFILES:
            if train.origin in active_hub_codes:
                trains_by_hub[train.origin].append(train)
            if train.destination in active_hub_codes:
                trains_by_hub[train.destination].append(train)

        corridor_by_hub: dict[str, str] = {}
        for edge in CORRIDOR_EDGES:
            corridor_by_hub.setdefault(edge.source, edge.id)
            corridor_by_hub.setdefault(edge.target, edge.id)

        bookings: list[BookingEvent] = []
        memory_ops: list[MemoryAccessOp] = []
        fare_inputs: list[FareInput] = []
        io_requests: list[IOTransferRequest] = []

        hub_booking_counts: dict[str, int] = defaultdict(int)
        hub_access_counts: dict[str, int] = defaultdict(int)
        hub_io_bytes: dict[str, int] = defaultdict(int)
        hub_fare_totals: dict[str, float] = defaultdict(float)

        operation_counts: dict[str, int] = {op_name: 0 for op_name in _TICKETING_OPS}
        hot_train_count = max(1, round(config.train_count * config.hot_train_fraction))
        hot_train_hits = 0
        hot_zipf_cdf = _build_zipf_cdf(hot_train_count, exponent=0.85)

        read_count = 0
        write_count = 0
        unique_pages: set[int] = set()
        unique_lines: set[int] = set()

        hasher = hashlib.sha256()
        seq_cursor = 0
        step_counter = 0

        hot_pages = max(2, min(6, config.working_set_pages // 4))
        lines_per_page = max(1, config.page_size_bytes // 64)
        base_vaddr = config.base_virtual_address
        page_size = config.page_size_bytes

        target_total_ops = config.target_memory_accesses
        remaining_ops = target_total_ops if target_total_ops is not None else 0

        for idx in range(config.booking_count):
            hub = rng.choices(active_hubs, weights=hub_weights, k=1)[0]
            candidate_trains = trains_by_hub.get(hub.code) or TRAIN_PROFILES
            train = rng.choice(candidate_trains)
            coach_class, class_mult = rng.choice(_COACH_MULTIPLIERS)
            passenger_count = rng.randint(1, 4)

            # Zipf-like selection across the 2,000-train virtual catalog
            if config.pattern in {WorkloadPattern.PEAK, WorkloadPattern.TATKAL_BURST}:
                if rng.random() < config.hot_request_share:
                    train_slot = bisect_left(hot_zipf_cdf, rng.random())
                    if train_slot >= hot_train_count:
                        train_slot = hot_train_count - 1
                    hot_train_hits += 1
                else:
                    train_slot = rng.randrange(hot_train_count, config.train_count) if config.train_count > hot_train_count else 0
                ticketing_op = rng.choices(_TICKETING_OPS, weights=_PEAK_OP_WEIGHTS, k=1)[0]
            else:
                # Normal / baseline distribution: mild skew (25% hot tier, 75% uniform)
                if rng.random() < 0.25:
                    train_slot = rng.randrange(0, hot_train_count)
                    hot_train_hits += 1
                else:
                    train_slot = rng.randrange(hot_train_count, config.train_count) if config.train_count > hot_train_count else 0
                ticketing_op = rng.choices(_TICKETING_OPS, weights=_NORMAL_OP_WEIGHTS, k=1)[0]

            operation_counts[ticketing_op] += 1

            if target_total_ops is not None:
                bookings_left = config.booking_count - idx
                ops_for_booking = max(1, remaining_ops // bookings_left)
                if idx == config.booking_count - 1:
                    ops_for_booking = max(1, remaining_ops)
                remaining_ops = max(0, remaining_ops - ops_for_booking)
                surge_factor = round(
                    rng.uniform(1.15, 1.45) if config.pattern in {WorkloadPattern.PEAK, WorkloadPattern.TATKAL_BURST} else rng.uniform(1.00, 1.20),
                    2,
                )
            elif config.pattern in {WorkloadPattern.TATKAL_BURST, WorkloadPattern.PEAK}:
                surge_factor = round(rng.uniform(1.15, 1.45), 2)
                ops_for_booking = rng.randint(12, 20)
            elif config.pattern == WorkloadPattern.SEQUENTIAL_SCAN:
                surge_factor = round(rng.uniform(1.00, 1.15), 2)
                ops_for_booking = rng.randint(10, 16)
            else:
                surge_factor = round(rng.uniform(1.00, 1.30), 2)
                ops_for_booking = rng.randint(8, 16)

            thread_id = idx % config.thread_count
            booking_id = f"PNR-{config.seed % 10000:04d}-{idx + 1:06d}"

            convenience_fee = 35.40 if coach_class in {"1A", "2A", "3A", "CC"} else 17.70
            gst_rate = 0.05 if coach_class in {"1A", "2A", "3A", "CC"} else 0.0
            fare_base = round(
                train.distance_km * train.base_rate_per_km * class_mult * surge_factor * passenger_count,
                2,
            )
            fare_total = round(fare_base * (1.0 + gst_rate) + convenience_fee, 2)

            io_blocks = rng.randint(2, 6)
            io_bytes = io_blocks * 512

            fare_inputs.append(
                FareInput.model_construct(
                    booking_id=booking_id,
                    distance_km=train.distance_km,
                    base_rate_per_km=train.base_rate_per_km,
                    class_multiplier=class_mult,
                    surge_factor=surge_factor,
                    convenience_fee=convenience_fee,
                    gst_rate=gst_rate,
                )
            )

            io_requests.append(
                IOTransferRequest.model_construct(
                    booking_id=booking_id,
                    operation=ticketing_op.upper(),
                    bytes_count=io_bytes,
                    blocks_count=io_blocks,
                )
            )

            hub_code_bytes = hub.code.encode("ascii")
            for op_idx in range(ops_for_booking):
                page_idx, line_idx, op_type, region = self._pick_memory_target(
                    rng=rng,
                    pattern=config.pattern,
                    working_set_pages=config.working_set_pages,
                    hot_pages=hot_pages,
                    lines_per_page=lines_per_page,
                    seq_cursor=seq_cursor,
                    op_idx=op_idx,
                    ops_for_booking=ops_for_booking,
                    train_slot=train_slot,
                    hot_train_count=hot_train_count,
                    ticketing_op=ticketing_op,
                )
                seq_cursor += 1
                word_offset = (op_idx * 8) % 64
                vaddr = base_vaddr + page_idx * page_size + line_idx * 64 + word_offset

                if op_type == MemoryOperation.READ:
                    read_count += 1
                else:
                    write_count += 1

                unique_pages.add(vaddr // page_size)
                unique_lines.add(vaddr // 64)

                op_record = MemoryAccessOp.model_construct(
                    step=step_counter,
                    thread_id=thread_id,
                    booking_id=booking_id,
                    hub_code=hub.code,
                    op=op_type,
                    virtual_address=vaddr,
                    virtual_address_hex=f"0x{vaddr:08X}",
                    size_bytes=8,
                    region=region,
                )
                memory_ops.append(op_record)
                _hash_op_parts(
                    hasher,
                    step_counter,
                    thread_id,
                    hub_code_bytes,
                    _OP_WRITE_CODE if op_type == MemoryOperation.WRITE else _OP_READ_CODE,
                    vaddr,
                )
                step_counter += 1

            arrival_time = (
                round(idx / config.arrival_rate_rps, 6)
                if config.arrival_rate_rps is not None
                else None
            )
            booking_event = BookingEvent.model_construct(
                booking_id=booking_id,
                sequence_no=idx + 1,
                thread_id=thread_id,
                hub_code=hub.code,
                corridor_id=train.corridor_id or corridor_by_hub.get(hub.code, "NDLS-CSMT"),
                train_number=train.train_number,
                train_name=train.name,
                coach_class=coach_class,
                distance_km=train.distance_km,
                passenger_count=passenger_count,
                surge_factor=surge_factor,
                fare_input_base=fare_total,
                io_bytes=io_bytes,
                access_count=ops_for_booking,
                arrival_time_seconds=arrival_time,
            )
            bookings.append(booking_event)
            hasher.update(f"{booking_id}:{train.train_number}:{train_slot}:{fare_total}:{io_bytes}".encode())

            hub_booking_counts[hub.code] += 1
            hub_access_counts[hub.code] += ops_for_booking
            hub_io_bytes[hub.code] += io_bytes
            hub_fare_totals[hub.code] += fare_total

        if config.arrival_rate_rps is not None:
            hasher.update(f":arrival_rate={config.arrival_rate_rps}".encode())

        hub_stats = [
            HubWorkloadStat(
                hub_code=hub.code,
                hub_name=hub.name,
                booking_count=hub_booking_counts[hub.code],
                memory_accesses=hub_access_counts[hub.code],
                io_bytes=hub_io_bytes[hub.code],
                avg_fare_inr=(
                    round(hub_fare_totals[hub.code] / hub_booking_counts[hub.code], 2)
                    if hub_booking_counts[hub.code] > 0
                    else 0.0
                ),
            )
            for hub in active_hubs
            if hub_booking_counts[hub.code] > 0
        ]
        hub_stats.sort(key=lambda item: item.booking_count, reverse=True)

        hot_share_actual = (hot_train_hits / len(bookings)) if bookings else 0.0

        summary = WorkloadSummary(
            seed=config.seed,
            pattern=config.pattern,
            booking_count=len(bookings),
            total_memory_accesses=len(memory_ops),
            read_count=read_count,
            write_count=write_count,
            unique_pages_touched=len(unique_pages),
            unique_cache_lines_touched=len(unique_lines),
            total_io_bytes=sum(req.bytes_count for req in io_requests),
            trace_digest=hasher.hexdigest()[:16],
            hub_stats=hub_stats,
            train_count=config.train_count,
            hot_train_count=hot_train_count,
            hot_train_share_actual=round(hot_share_actual, 4),
            operation_counts=operation_counts,
            offered_arrival_rate_rps=config.arrival_rate_rps,
            simulated_arrival_window_seconds=(
                round((len(bookings) - 1) / config.arrival_rate_rps, 6)
                if config.arrival_rate_rps is not None and bookings
                else None
            ),
        )

        limit = config.preview_limit
        response = WorkloadTraceResponse(
            experiment_id=experiment_id,
            config=config,
            summary=summary,
            bookings_preview=bookings[:limit],
            memory_trace_preview=memory_ops[:limit],
            fare_inputs_preview=fare_inputs[:limit],
            io_requests_preview=io_requests[:limit],
        )

        return GeneratedWorkloadBundle(
            response=response,
            bookings=bookings,
            memory_ops=memory_ops,
            fare_inputs=fare_inputs,
            io_requests=io_requests,
        )

    def _pick_memory_target(
        self,
        *,
        rng: random.Random,
        pattern: WorkloadPattern,
        working_set_pages: int,
        hot_pages: int,
        lines_per_page: int,
        seq_cursor: int,
        op_idx: int,
        ops_for_booking: int,
        train_slot: int,
        hot_train_count: int,
        ticketing_op: str,
    ) -> tuple[int, int, MemoryOperation, str]:
        """Select deterministic page index, cache line, R/W op, and memory region."""
        is_final_commit = op_idx >= ops_for_booking - 2
        is_hot_train = train_slot < hot_train_count

        if pattern == WorkloadPattern.PEAK:
            if is_hot_train and rng.random() < 0.85:
                page_idx = train_slot % hot_pages
                line_idx = (train_slot * 2 + op_idx) % min(12, lines_per_page)
                region = f"{ticketing_op}_hot"
            else:
                page_idx = (train_slot + rng.randrange(0, working_set_pages)) % working_set_pages
                line_idx = rng.randrange(0, lines_per_page)
                region = ticketing_op
            write_prob = 0.40 if ticketing_op in {"ticket_booking", "refund_request"} else 0.25
            op_type = MemoryOperation.WRITE if is_final_commit or rng.random() < write_prob else MemoryOperation.READ
            return page_idx, line_idx, op_type, region

        if pattern == WorkloadPattern.NORMAL:
            if is_hot_train and rng.random() < 0.45:
                page_idx = train_slot % max(hot_pages, min(working_set_pages, 16))
                line_idx = (train_slot + op_idx) % lines_per_page
                region = f"{ticketing_op}_warm"
            else:
                page_idx = rng.randrange(0, working_set_pages)
                line_idx = rng.randrange(0, lines_per_page)
                region = ticketing_op
            op_type = MemoryOperation.WRITE if is_final_commit or rng.random() < 0.22 else MemoryOperation.READ
            return page_idx, line_idx, op_type, region

        if pattern == WorkloadPattern.TATKAL_BURST:
            if rng.random() < 0.85:
                page_idx = rng.randrange(0, hot_pages)
                line_idx = rng.randrange(0, min(8, lines_per_page))
                region = "seat_inventory_hot"
            else:
                page_idx = rng.randrange(0, working_set_pages)
                line_idx = rng.randrange(0, lines_per_page)
                region = "pnr_index"
            op_type = MemoryOperation.WRITE if is_final_commit or rng.random() < 0.35 else MemoryOperation.READ
            return page_idx, line_idx, op_type, region

        if pattern == WorkloadPattern.SEQUENTIAL_SCAN:
            total_lines = working_set_pages * lines_per_page
            linear_line = seq_cursor % total_lines
            page_idx = linear_line // lines_per_page
            line_idx = linear_line % lines_per_page
            op_type = MemoryOperation.WRITE if is_final_commit else MemoryOperation.READ
            return page_idx, line_idx, op_type, "coach_berth_table"

        if pattern == WorkloadPattern.RANDOM_PNR:
            page_idx = rng.randrange(0, working_set_pages)
            line_idx = rng.randrange(0, lines_per_page)
            op_type = MemoryOperation.WRITE if rng.random() < 0.30 else MemoryOperation.READ
            return page_idx, line_idx, op_type, "pnr_hash_bucket"

        # MIXED realistic ticketing workload: hot inventory + sequential coach check + PNR commit
        roll = rng.random()
        if roll < 0.50:
            page_idx = rng.randrange(0, hot_pages)
            line_idx = rng.randrange(0, min(12, lines_per_page))
            region = "seat_inventory_hot"
            op_type = MemoryOperation.WRITE if is_final_commit else MemoryOperation.READ
        elif roll < 0.80:
            total_lines = working_set_pages * lines_per_page
            linear_line = seq_cursor % total_lines
            page_idx = linear_line // lines_per_page
            line_idx = linear_line % lines_per_page
            region = "coach_berth_table"
            op_type = MemoryOperation.READ
        else:
            page_idx = rng.randrange(0, working_set_pages)
            line_idx = rng.randrange(0, lines_per_page)
            region = "pnr_hash_bucket"
            op_type = MemoryOperation.WRITE if is_final_commit or rng.random() < 0.4 else MemoryOperation.READ

        return page_idx, line_idx, op_type, region
