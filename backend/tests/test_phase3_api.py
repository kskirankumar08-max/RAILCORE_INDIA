from pathlib import Path
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.database import init_db
from app.main import create_app


def _client(tmp_path: Path) -> TestClient:
    db_file = tmp_path / "phase3_api.db"
    settings.sqlite_db_path = str(db_file)
    init_db(db_file)
    return TestClient(create_app())


def test_phase3_meta_and_defaults(tmp_path: Path) -> None:
    client = _client(tmp_path)

    meta = client.get("/api/v1/meta").json()
    assert meta["current_phase"] >= 3
    by_id = {m["id"]: m for m in meta["modules"]}
    assert by_id["floating_point"]["implemented"] is True
    assert by_id["io_controller"]["implemented"] is True

    defaults = client.get("/api/v1/config/defaults").json()
    assert defaults["floating_point"]["base_fare"] == 1245.50
    assert defaults["io"]["isr_overhead_cycles_per_word"] == 44
    assert defaults["io"]["dma_setup_completion_cycles"] == 300
    assert defaults["io"]["dma_cycle_steal_cycles_per_word"] == 1


def test_arithmetic_calculate_endpoint_and_persistence(tmp_path: Path) -> None:
    client = _client(tmp_path)

    res = client.post(
        "/api/v1/arithmetic/calculate",
        json={
            "base_fare": "1245.1234567890123456789",
            "gst_percent": "5.0",
            "tatkal_percent": "30.0",
            "cancellation_percent": "25.0",
            "batch_bookings": 2000,
            "inspect_value": 0.1,
            "persist": True,
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["experiment_id"] is not None
    assert body["components"][0]["exact_decimal"] == "1245.1234567890123456789"
    assert len(body["total_payable_breakdown"]["binary_32bit"].replace(" ", "")) == 32
    assert body["custom_inspection"]["hex_repr"] == "0x3DCCCCCD"

    bad_res = client.post("/api/v1/arithmetic/calculate", json={"base_fare": -10.0})
    assert bad_res.status_code == 422


def test_arithmetic_inspect_endpoint_special_values(tmp_path: Path) -> None:
    client = _client(tmp_path)

    neg_zero = client.get("/api/v1/arithmetic/inspect?value=-0").json()
    assert neg_zero["sign_bit"] == "1"
    assert neg_zero["binary_32bit"].replace(" ", "") == "10000000000000000000000000000000"
    assert neg_zero["hex_repr"] == "0x80000000"
    assert neg_zero["classification"] == "negative zero"

    nan_res = client.get("/api/v1/arithmetic/inspect?value=nan")
    assert nan_res.status_code == 200
    assert nan_res.json()["classification"] == "nan"
    assert nan_res.json()["float32_value"] is None

    inf_res = client.get("/api/v1/arithmetic/inspect?value=inf")
    assert inf_res.status_code == 200
    assert inf_res.json()["classification"] == "infinity"
    assert inf_res.json()["float32_value"] is None


def test_io_simulate_and_compare_endpoints(tmp_path: Path) -> None:
    client = _client(tmp_path)

    sim_res = client.post(
        "/api/v1/io/simulate",
        json={"mode": "dma_cycle_stealing", "io": {"transfer_size_bytes": 4096}},
    )
    assert sim_res.status_code == 200
    sim_data = sim_res.json()
    assert sim_data["word_count"] == 1024
    assert sim_data["dma_overhead_cycles"] == 300
    assert sim_data["bus_contention_cycles"] == 1024

    cmp_res = client.post(
        "/api/v1/io/compare",
        json={"io": {"transfer_size_bytes": 4096}, "persist": True},
    )
    assert cmp_res.status_code == 200
    cmp_data = cmp_res.json()
    assert cmp_data["experiment_id"] is not None
    assert cmp_data["best_cpu_efficiency_mode"] == "dma_cycle_stealing"
    assert len(cmp_data["methods"]) == 4
    assert len(cmp_data["size_scaling"]) >= 4

    bad_io = client.post("/api/v1/io/compare", json={"io": {"transfer_size_bytes": 1003, "word_size_bytes": 4}})
    assert bad_io.status_code == 422
