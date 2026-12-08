from app.schemas.common import MemoryOperation, WorkloadPattern
from app.schemas.workload import WorkloadConfig
from app.simulator.workload.generator import TicketingWorkloadGenerator
from app.simulator.workload.topology import get_network_topology


def test_topology_has_connected_indian_hubs() -> None:
    topology = get_network_topology()
    hub_codes = {hub.code for hub in topology.hubs}
    expected_20_hubs = {
        "NDLS", "CSMT", "MAS", "HWH", "SBC", "SC", "ADI", "PUNE", "JP", "LKO",
        "BPL", "NGP", "PNBE", "GHY", "BBS", "VSKP", "ERS", "TVC", "BSB", "JAT",
    }
    assert expected_20_hubs.issubset(hub_codes)
    assert len(topology.hubs) == 20
    assert len(topology.corridors) >= 20
    assert len(topology.trains) >= 12
    for corridor in topology.corridors:
        assert corridor.source in hub_codes
        assert corridor.target in hub_codes

    # Verify all 6 corridor colour groups are present
    corridor_colors = {corridor.color for corridor in topology.corridors}
    assert len(corridor_colors) == 6

    # BFS connectivity check across undirected corridor graph from NDLS
    adj: dict[str, set[str]] = {code: set() for code in hub_codes}
    for edge in topology.corridors:
        adj[edge.source].add(edge.target)
        adj[edge.target].add(edge.source)
    visited: set[str] = set()
    queue = ["NDLS"]
    while queue:
        cur = queue.pop(0)
        if cur in visited:
            continue
        visited.add(cur)
        queue.extend(adj[cur] - visited)
    assert visited == hub_codes


def test_workload_generator_is_strictly_deterministic() -> None:
    cfg = WorkloadConfig(
        seed=2026,
        booking_count=60,
        pattern=WorkloadPattern.MIXED,
        thread_count=4,
    )
    gen_a = TicketingWorkloadGenerator()
    gen_b = TicketingWorkloadGenerator()

    trace_a = gen_a.generate(cfg)
    trace_b = gen_b.generate(cfg)

    assert trace_a.summary.trace_digest == trace_b.summary.trace_digest
    assert trace_a.summary.total_memory_accesses == trace_b.summary.total_memory_accesses
    assert trace_a.bookings_preview == trace_b.bookings_preview
    assert trace_a.memory_trace_preview == trace_b.memory_trace_preview

    trace_diff = gen_a.generate(WorkloadConfig(seed=9999, booking_count=60, pattern=WorkloadPattern.MIXED))
    assert trace_diff.summary.trace_digest != trace_a.summary.trace_digest


def test_workload_patterns_produce_distinct_locality_profiles() -> None:
    gen = TicketingWorkloadGenerator()
    tatkal = gen.generate(WorkloadConfig(seed=42, booking_count=80, pattern=WorkloadPattern.TATKAL_BURST))
    random_pnr = gen.generate(WorkloadConfig(seed=42, booking_count=80, pattern=WorkloadPattern.RANDOM_PNR))
    sequential = gen.generate(WorkloadConfig(seed=42, booking_count=80, pattern=WorkloadPattern.SEQUENTIAL_SCAN))

    assert tatkal.summary.booking_count == 80
    assert tatkal.summary.total_memory_accesses > 0
    assert tatkal.summary.read_count > 0
    assert tatkal.summary.write_count > 0
    # Tatkal burst targets hot seat-inventory pages, so it touches fewer unique pages than random PNR scans
    assert tatkal.summary.unique_pages_touched <= random_pnr.summary.unique_pages_touched
    assert sequential.summary.total_io_bytes > 0
    assert all(op.op in {MemoryOperation.READ, MemoryOperation.WRITE} for op in sequential.memory_trace_preview)


def test_workload_hub_filter_restricts_bookings() -> None:
    gen = TicketingWorkloadGenerator()
    trace = gen.generate(WorkloadConfig(seed=7, booking_count=30, hub_filter=["NDLS", "CSMT"]))
    assert all(b.hub_code in {"NDLS", "CSMT"} for b in trace.bookings_preview)
    assert {h.hub_code for h in trace.summary.hub_stats}.issubset({"NDLS", "CSMT"})
