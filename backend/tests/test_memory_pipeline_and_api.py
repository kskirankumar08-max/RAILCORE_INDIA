from pathlib import Path
from fastapi.testclient import TestClient
import pytest

from app.core.config import settings
from app.db.database import init_db
from app.main import create_app


def _client(tmp_path: Path) -> TestClient:
    db_file = tmp_path / "phase2_api.db"
    settings.sqlite_db_path = str(db_file)
    init_db(db_file)
    return TestClient(create_app())


def test_defaults_and_meta_endpoints(tmp_path: Path) -> None:
    client = _client(tmp_path)

    defaults_res = client.get("/api/v1/config/defaults")
    assert defaults_res.status_code == 200
    defaults = defaults_res.json()
    assert defaults["cache"]["l1"]["size_kb"] == 16
    assert defaults["cache"]["l1"]["block_size_bytes"] == 32
    assert defaults["cache"]["l1"]["associativity"] == 4
    assert defaults["cache"]["l2"]["size_kb"] == 256
    assert defaults["vm"]["physical_frames"] == 64

    meta = client.get("/api/v1/meta").json()
    assert meta["current_phase"] >= 2
    by_id = {m["id"]: m for m in meta["modules"]}
    assert by_id["cache"]["implemented"] is True
    assert by_id["virtual_memory"]["implemented"] is True


def test_cache_simulate_and_compare_endpoints(tmp_path: Path) -> None:
    client = _client(tmp_path)

    sim_res = client.post(
        "/api/v1/cache/simulate",
        json={
            "workload": {"seed": 42, "booking_count": 40, "pattern": "tatkal_burst"},
            "persist": True,
            "experiment_name": "Phase 2 Cache Baseline",
        },
    )
    assert sim_res.status_code == 200
    data = sim_res.json()
    assert data["experiment_id"] is not None
    assert data["total_accesses"] > 0
    assert 0.0 <= data["l1"]["hit_ratio"] <= 1.0
    assert data["amat_cycles"] >= 1.0
    assert len(data["trace_sample"]) > 0

    # Verify persisted to SQLite experiments
    exp_res = client.get(f"/api/v1/experiments/{data['experiment_id']}")
    assert exp_res.status_code == 200
    assert len(exp_res.json()["results"]) == 1

    cmp_res = client.post(
        "/api/v1/cache/compare",
        json={
            "workload": {"seed": 42, "booking_count": 30, "pattern": "mixed"},
            "variants": [
                {
                    "label": "Direct Mapped",
                    "cache": {
                        "l1": {"size_kb": 4, "block_size_bytes": 32, "associativity": 1, "mapping_policy": "direct_mapped"}
                    },
                },
                {
                    "label": "4-Way Set Assoc",
                    "cache": {
                        "l1": {"size_kb": 4, "block_size_bytes": 32, "associativity": 4, "mapping_policy": "set_associative"}
                    },
                },
            ],
        },
    )
    assert cmp_res.status_code == 200
    points = cmp_res.json()["points"]
    assert len(points) == 2


def test_virtual_memory_and_integrated_pipeline_endpoints(tmp_path: Path) -> None:
    client = _client(tmp_path)

    vm_res = client.post(
        "/api/v1/virtual-memory/simulate",
        json={
            "workload": {"seed": 42, "booking_count": 40, "pattern": "random_pnr"},
            "vm": {"physical_frames": 16, "tlb_entries": 8, "replacement_policy": "lru"},
            "persist": True,
        },
    )
    assert vm_res.status_code == 200
    vm_data = vm_res.json()
    assert vm_data["experiment_id"] is not None
    assert vm_data["total_translations"] > 0
    assert vm_data["page_faults"] >= 1

    # Alias route /api/v1/memory/simulate from master spec
    alias_res = client.post(
        "/api/v1/memory/simulate",
        json={"workload": {"seed": 42, "booking_count": 20}},
    )
    assert alias_res.status_code == 200

    # Integrated VA -> PA -> Cache pipeline
    pipe_req = {
        "workload": {"seed": 42, "booking_count": 35, "pattern": "mixed"},
        "vm": {"page_size_bytes": 4096, "physical_frames": 32, "tlb_entries": 8},
        "cache": {},
        "persist": True,
        "experiment_name": "Integrated VA-PA-Cache",
    }
    pipe_res1 = client.post("/api/v1/memory-pipeline/simulate", json=pipe_req)
    pipe_res2 = client.post("/api/v1/memory-pipeline/simulate", json={**pipe_req, "persist": False})
    assert pipe_res1.status_code == 200
    p1 = pipe_res1.json()
    p2 = pipe_res2.json()
    assert p1["offset_preserved_all"] is True
    assert p1["combined_total_cycles"] == p2["combined_total_cycles"]
    assert p1["combined_emat_cycles"] == p2["combined_emat_cycles"]
    assert len(p1["pipeline_sample"]) > 0


def test_api_32bit_address_bounds_and_storage_pipeline(tmp_path: Path) -> None:
    client = _client(tmp_path)

    # Zero address & max boundary within working set succeed
    ok_zero = client.post(
        "/api/v1/cache/simulate",
        json={"workload": {"seed": 42, "booking_count": 5, "base_virtual_address": 0}},
    )
    assert ok_zero.status_code == 200

    # Negative base VA, >32-bit VA, and working-set 32-bit overflow must return 422
    bad_neg = client.post(
        "/api/v1/cache/simulate",
        json={"workload": {"seed": 42, "booking_count": 5, "base_virtual_address": -4096}},
    )
    assert bad_neg.status_code == 422

    bad_over = client.post(
        "/api/v1/cache/simulate",
        json={"workload": {"seed": 42, "booking_count": 5, "base_virtual_address": 0x1_0000_0000}},
    )
    assert bad_over.status_code == 422

    bad_ws_overflow = client.post(
        "/api/v1/virtual-memory/simulate",
        json={
            "workload": {
                "seed": 42,
                "booking_count": 5,
                "base_virtual_address": 0xFFFF_F000,
                "working_set_pages": 8,
                "page_size_bytes": 4096,
            }
        },
    )
    assert bad_ws_overflow.status_code == 422

    # Pipeline with I/O storage model enabled
    pipe_io = client.post(
        "/api/v1/memory-pipeline/simulate",
        json={
            "workload": {"seed": 42, "booking_count": 20, "pattern": "random_pnr"},
            "vm": {
                "page_size_bytes": 4096,
                "physical_frames": 8,
                "tlb_entries": 4,
                "use_io_storage_model": True,
                "page_fault_io_mode": "dma_cycle_stealing",
            },
        },
    )
    assert pipe_io.status_code == 200
    body = pipe_io.json()
    vm = body["virtual_memory"]
    assert vm["storage_model_enabled"] is True
    assert vm["storage_io_mode"] == "dma_cycle_stealing"
    assert vm["page_fault_storage_transfers"] == vm["page_faults"]
    assert body["combined_total_cycles"] == vm["total_vm_stall_cycles"] + body["cache"]["total_stall_cycles"]

    # Workload arrival_rate_rps API validation and response exposure
    wl_ok = client.post(
        "/api/v1/workloads/generate",
        json={"seed": 42, "booking_count": 5, "arrival_rate_rps": 250.0, "persist": False},
    )
    assert wl_ok.status_code == 200
    wl_body = wl_ok.json()
    assert wl_body["summary"]["offered_arrival_rate_rps"] == 250.0
    assert wl_body["bookings_preview"][1]["arrival_time_seconds"] == pytest.approx(1 / 250.0, rel=1e-6)

    wl_bad = client.post(
        "/api/v1/workloads/generate",
        json={"seed": 42, "booking_count": 5, "arrival_rate_rps": -5.0, "persist": False},
    )
    assert wl_bad.status_code == 422
