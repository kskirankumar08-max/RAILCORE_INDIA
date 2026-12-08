from pathlib import Path
import time
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.database import init_db
from app.db.repository import ExperimentRepository
from app.main import create_app


def _client(tmp_path: Path) -> TestClient:
    db_file = tmp_path / "phase4_api.db"
    settings.sqlite_db_path = str(db_file)
    init_db(db_file)
    return TestClient(create_app())


def test_phase4_meta_and_workloads_generate_endpoint(tmp_path: Path) -> None:
    client = _client(tmp_path)

    meta = client.get("/api/v1/meta").json()
    assert meta["current_phase"] >= 4
    by_id = {m["id"]: m for m in meta["modules"]}
    assert by_id["parallel"]["implemented"] is True
    assert by_id["metrics"]["implemented"] is True

    wl_res = client.post(
        "/api/v1/workloads/generate",
        json={"seed": 42, "booking_count": 200, "pattern": "peak", "train_count": 2000},
    )
    assert wl_res.status_code == 200
    wl_data = wl_res.json()
    assert wl_data["summary"]["pattern"] == "peak"
    assert wl_data["summary"]["train_count"] == 2000


def test_parallel_simulate_and_persistence(tmp_path: Path) -> None:
    client = _client(tmp_path)

    res = client.post(
        "/api/v1/parallel/simulate",
        json={
            "workload": {"seed": 42, "booking_count": 80, "pattern": "peak"},
            "parallel": {"thread_count": 4},
            "persist": True,
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["experiment_id"] is not None
    assert body["active_threads"] == 4
    assert len(body["core_stats"]) == 4
    assert len(body["scaling_curve"]) == 4
    assert "modelled_speedup" in body["scaling_curve"][0]
    assert "modelled_efficiency_pct" in body["scaling_curve"][0]
    assert "not a discrete-event" in body["assumptions"]["model_type"].lower()


def test_unified_simulation_respects_io_mode_and_cycle_consistency(tmp_path: Path) -> None:
    client = _client(tmp_path)

    pio_res = client.post(
        "/api/v1/simulations/run",
        json={
            "experiment_name": "Unified PIO",
            "workload": {"seed": 42, "booking_count": 50, "pattern": "peak"},
            "io_mode": "programmed_io",
            "parallel": {"thread_count": 4},
            "persist": True,
        },
    )
    dma_res = client.post(
        "/api/v1/simulations/run",
        json={
            "experiment_name": "Unified DMA",
            "workload": {"seed": 42, "booking_count": 50, "pattern": "peak"},
            "io_mode": "dma_cycle_stealing",
            "parallel": {"thread_count": 4},
            "persist": True,
        },
    )
    assert pio_res.status_code == 200
    assert dma_res.status_code == 200
    pio = pio_res.json()
    dma = dma_res.json()

    assert pio["io_selected_mode"] == "programmed_io"
    assert dma["io_selected_mode"] == "dma_cycle_stealing"
    assert pio["io_cpu_availability_pct"] == 0.0
    assert dma["io_cpu_availability_pct"] > 90.0
    assert pio["total_cpu_cycles"] > dma["total_cpu_cycles"]

    # Reconcile total_cpu_cycles with cpi_breakdown
    est_inst = dma["total_memory_accesses"] / 0.35
    expected_from_cpi = round(est_inst * dma["cpi_breakdown"]["effective_cpi"])
    assert abs(dma["total_cpu_cycles"] - expected_from_cpi) <= 5
    # Verify cycle components sum to total_cpu_cycles
    comp_sum = (
        dma["cycle_breakdown"]["base_compute_cycles"]
        + dma["cycle_breakdown"]["cache_stall_cycles"]
        + dma["cycle_breakdown"]["vm_stall_cycles"]
        + dma["cycle_breakdown"]["io_cpu_cycles"]
        + dma["cycle_breakdown"]["coherence_stall_cycles"]
    )
    assert dma["total_cpu_cycles"] == comp_sum


def test_unified_simulation_analytics_compare_and_csv_rfc4180_export(tmp_path: Path) -> None:
    client = _client(tmp_path)

    empty_overview = client.get("/api/v1/analytics/overview").json()
    assert empty_overview["total_experiments"] == 0
    assert empty_overview["avg_l1_hit_ratio"] is None

    run_a = client.post(
        "/api/v1/simulations/run",
        json={
            "experiment_name": 'Peak, "Tatkal" Run',
            "workload": {"seed": 42, "booking_count": 60, "pattern": "peak"},
            "parallel": {"thread_count": 4},
            "persist": True,
        },
    )
    run_b = client.post(
        "/api/v1/simulations/run",
        json={
            "experiment_name": "Normal Run",
            "workload": {"seed": 42, "booking_count": 60, "pattern": "normal"},
            "parallel": {"thread_count": 8},
            "persist": True,
        },
    )
    assert run_a.status_code == 200
    assert run_b.status_code == 200
    id_a = run_a.json()["experiment_id"]
    id_b = run_b.json()["experiment_id"]

    overview = client.get("/api/v1/analytics/overview").json()
    assert overview["total_experiments"] == 2
    assert overview["completed_results"] == 2
    assert overview["avg_l1_hit_ratio"] is not None
    assert overview["avg_parallel_speedup"] is not None

    cmp_res = client.post(
        "/api/v1/simulations/compare",
        json={"experiment_ids": [id_a, id_b]},
    )
    assert cmp_res.status_code == 200
    assert len(cmp_res.json()["items"]) == 2

    charts_res = client.post(
        "/api/v1/analytics/sweeps",
        json={"seed": 42, "booking_count": 40, "pattern": "peak"},
    )
    assert charts_res.status_code == 200
    charts = charts_res.json()
    for key in (
        "associativity_chart",
        "replacement_policy_chart",
        "block_size_chart",
        "capacity_chart",
        "tlb_size_chart",
        "physical_frames_chart",
        "io_modes_chart",
        "parallel_threads_chart",
    ):
        assert len(charts[key]) >= 3

    # Verify RFC 4180 CSV escaping for commas & double quotes
    csv_res = client.get(f"/api/v1/experiments/{id_a}/export?format=csv")
    assert csv_res.status_code == 200
    assert "text/csv" in csv_res.headers["content-type"]
    assert '"Peak, ""Tatkal"" Run"' in csv_res.text

    all_csv = client.get("/api/v1/experiments/export/csv")
    assert all_csv.status_code == 200
    assert "Normal Run" in all_csv.text


def test_background_simulation_job_execution_and_unknown_404(tmp_path: Path) -> None:
    client = _client(tmp_path)

    assert client.get("/api/v1/simulations/jobs/nonexistent-id").status_code == 404
    assert client.post("/api/v1/simulations/jobs/nonexistent-id/cancel").status_code == 404

    start_res = client.post(
        "/api/v1/simulations/jobs",
        json={
            "experiment_name": "Async Job Test",
            "workload": {"seed": 42, "booking_count": 40, "pattern": "peak"},
            "persist": True,
        },
    )
    assert start_res.status_code == 202
    job_id = start_res.json()["job_id"]

    final_status = None
    for _ in range(40):
        poll = client.get(f"/api/v1/simulations/jobs/{job_id}").json()
        final_status = poll
        if poll["status"] in {"completed", "failed", "cancelled"}:
            break
        time.sleep(0.05)

    assert final_status is not None
    assert final_status["status"] == "completed"
    assert final_status["experiment_id"] is not None
    assert final_status["result"]["l1_hit_ratio"] >= 0.0

    # Cancelling an already completed job must return completed truthfully (not cancelled!)
    after_cancel = client.post(f"/api/v1/simulations/jobs/{job_id}/cancel").json()
    assert after_cancel["status"] == "completed"


def test_background_job_cancellation_prevents_partial_persistence(tmp_path: Path) -> None:
    client = _client(tmp_path)
    repo = ExperimentRepository(tmp_path / "phase4_api.db")

    # Launch a large 200k-access job and immediately request cancellation
    start_res = client.post(
        "/api/v1/simulations/jobs",
        json={
            "experiment_name": "Cancelled Large Job",
            "workload": {
                "seed": 42,
                "booking_count": 1000,
                "pattern": "peak",
                "target_memory_accesses": 120_000,
            },
            "persist": True,
        },
    )
    assert start_res.status_code == 202
    job_id = start_res.json()["job_id"]

    cancel_res = client.post(f"/api/v1/simulations/jobs/{job_id}/cancel")
    assert cancel_res.status_code == 200
    assert cancel_res.json()["status"] == "cancelled"

    # Wait briefly for worker to settle
    time.sleep(0.4)
    poll = client.get(f"/api/v1/simulations/jobs/{job_id}").json()
    assert poll["status"] == "cancelled"
    assert poll["experiment_id"] is None

    # Ensure zero experiment rows were leaked into SQLite
    items, total = repo.list_experiments(limit=50, offset=0)
    assert total == 0
    assert items == []
