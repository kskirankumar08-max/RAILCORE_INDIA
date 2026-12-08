import pytest
from pydantic import ValidationError

from app.schemas.common import WorkloadPattern
from app.schemas.workload import WorkloadConfig
from app.simulator.workload.generator import TicketingWorkloadGenerator


def test_normal_and_peak_zipf_modes_reproducibility() -> None:
    gen = TicketingWorkloadGenerator()
    cfg_peak = WorkloadConfig(
        seed=42,
        booking_count=400,
        pattern=WorkloadPattern.PEAK,
        train_count=2000,
        hot_train_fraction=0.10,
        hot_request_share=0.719,
    )
    res_a = gen.generate(cfg_peak)
    res_b = gen.generate(cfg_peak)

    assert res_a.summary.trace_digest == res_b.summary.trace_digest
    assert res_a.summary.train_count == 2000
    assert res_a.summary.hot_train_count == 200
    # Peak Zipf targets ~71.9% hot train share (within statistical sampling tolerance)
    assert 0.62 <= res_a.summary.hot_train_share_actual <= 0.82

    cfg_normal = cfg_peak.model_copy(update={"pattern": WorkloadPattern.NORMAL})
    res_norm = gen.generate(cfg_normal)
    assert res_norm.summary.trace_digest != res_a.summary.trace_digest
    # Normal mode is less concentrated on hot trains than Peak mode
    assert res_norm.summary.hot_train_share_actual < res_a.summary.hot_train_share_actual


def test_five_ticketing_operations_represented() -> None:
    gen = TicketingWorkloadGenerator()
    res = gen.generate(WorkloadConfig(seed=77, booking_count=300, pattern=WorkloadPattern.PEAK))
    ops = res.summary.operation_counts
    assert set(ops.keys()) == {
        "seat_map_query",
        "pnr_enquiry",
        "ticket_booking",
        "fare_table_access",
        "refund_request",
    }
    assert all(count > 0 for count in ops.values())


def test_200k_memory_access_peak_workload_and_validation() -> None:
    with pytest.raises(ValidationError):
        WorkloadConfig(train_count=5)
    with pytest.raises(ValidationError):
        WorkloadConfig(target_memory_accesses=50)

    gen = TicketingWorkloadGenerator()
    cfg_200k = WorkloadConfig(
        seed=42,
        booking_count=2000,
        pattern=WorkloadPattern.PEAK,
        train_count=2000,
        target_memory_accesses=200_000,
        preview_limit=25,
    )
    bundle = gen.generate_bundle(cfg_200k)
    assert bundle.response.summary.total_memory_accesses == 200_000
    assert len(bundle.memory_ops) == 200_000
    assert len(bundle.response.memory_trace_preview) == 25


def test_full_trace_digest_sensitive_beyond_25000_ops() -> None:
    from app.simulator.workload.generator import _hash_memory_op
    import hashlib

    gen = TicketingWorkloadGenerator()
    cfg = WorkloadConfig(
        seed=42,
        booking_count=3000,
        pattern=WorkloadPattern.PEAK,
        target_memory_accesses=30_000,
        preview_limit=10,
    )
    bundle_a = gen.generate_bundle(cfg)
    bundle_b = gen.generate_bundle(cfg)
    assert bundle_a.response.summary.trace_digest == bundle_b.response.summary.trace_digest

    # Verify changing any single operation beyond step 25,000 (including step 25,001, not divisible by 8)
    # alters the SHA-256 hash!
    h1 = hashlib.sha256()
    h2 = hashlib.sha256()
    for op in bundle_a.memory_ops:
        _hash_memory_op(h1, op)
        if op.step == 25_001:
            mutated = op.model_copy(update={"virtual_address": op.virtual_address + 64})
            _hash_memory_op(h2, mutated)
        else:
            _hash_memory_op(h2, op)

    assert h1.hexdigest()[:16] != h2.hexdigest()[:16]


def test_arrival_rate_deterministic_timestamps_and_validation() -> None:
    with pytest.raises(ValidationError):
        WorkloadConfig(arrival_rate_rps=0.0)
    with pytest.raises(ValidationError):
        WorkloadConfig(arrival_rate_rps=-25.0)
    with pytest.raises(ValidationError):
        WorkloadConfig(arrival_rate_rps=float("nan"))
    with pytest.raises(ValidationError):
        WorkloadConfig(arrival_rate_rps=float("inf"))

    gen = TicketingWorkloadGenerator()
    cfg_none = WorkloadConfig(seed=42, booking_count=10, pattern=WorkloadPattern.PEAK)
    res_none = gen.generate(cfg_none)
    assert res_none.summary.offered_arrival_rate_rps is None
    assert res_none.summary.simulated_arrival_window_seconds is None
    assert all(b.arrival_time_seconds is None for b in res_none.bookings_preview)

    cfg_50 = WorkloadConfig(seed=42, booking_count=10, pattern=WorkloadPattern.PEAK, arrival_rate_rps=50.0)
    cfg_200 = WorkloadConfig(seed=42, booking_count=10, pattern=WorkloadPattern.PEAK, arrival_rate_rps=200.0)

    res_50a = gen.generate(cfg_50)
    res_50b = gen.generate(cfg_50)
    res_200 = gen.generate(cfg_200)

    assert res_50a.summary.trace_digest == res_50b.summary.trace_digest
    assert res_50a.summary.offered_arrival_rate_rps == 50.0
    assert res_50a.summary.simulated_arrival_window_seconds == pytest.approx(9 / 50.0, rel=1e-6)
    times_50 = [b.arrival_time_seconds for b in res_50a.bookings_preview]
    times_200 = [b.arrival_time_seconds for b in res_200.bookings_preview]
    assert times_50 == sorted(times_50)
    assert times_50[0] == 0.0
    assert times_50[5] == pytest.approx(5 / 50.0, rel=1e-6)
    assert times_200[5] == pytest.approx(5 / 200.0, rel=1e-6)
    # Preserves booking/memory/Zipf generation identically
    assert res_50a.summary.total_memory_accesses == res_none.summary.total_memory_accesses
    assert res_50a.summary.hot_train_share_actual == res_none.summary.hot_train_share_actual
