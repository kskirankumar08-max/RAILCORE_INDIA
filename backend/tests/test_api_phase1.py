from pathlib import Path
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.database import init_db
from app.main import create_app


def _make_test_client(tmp_path: Path) -> TestClient:
    db_file = tmp_path / "api_test.db"
    settings.sqlite_db_path = str(db_file)
    init_db(db_file)
    app = create_app()
    return TestClient(app)


def test_health_and_meta_endpoints(tmp_path: Path) -> None:
    client = _make_test_client(tmp_path)
    health_res = client.get("/api/v1/health")
    assert health_res.status_code == 200
    body = health_res.json()
    assert body["status"] == "ok"
    assert body["db_status"] == "ok"

    meta_res = client.get("/api/v1/meta")
    assert meta_res.status_code == 200
    meta = meta_res.json()
    assert meta["current_phase"] >= 1
    assert len(meta["modules"]) == 6


def test_workload_topology_and_persisted_generation(tmp_path: Path) -> None:
    client = _make_test_client(tmp_path)

    topo_res = client.get("/api/v1/workload/topology")
    assert topo_res.status_code == 200
    topo = topo_res.json()
    assert len(topo["hubs"]) == 20

    net_res = client.get("/api/v1/network")
    assert net_res.status_code == 200
    assert len(net_res.json()["hubs"]) == 20

    gen_payload = {
        "seed": 123,
        "booking_count": 40,
        "pattern": "tatkal_burst",
        "persist": True,
        "experiment_name": "Tatkal Burst Trace #1",
    }
    res1 = client.post("/api/v1/workload/generate", json=gen_payload)
    assert res1.status_code == 200
    data1 = res1.json()
    assert data1["experiment_id"] is not None
    assert data1["summary"]["booking_count"] == 40

    # Identical seed/config must reproduce identical trace_digest
    res2 = client.post("/api/v1/workload/generate", json={**gen_payload, "persist": False})
    assert res2.status_code == 200
    assert res2.json()["summary"]["trace_digest"] == data1["summary"]["trace_digest"]

    # Verify persisted experiment is retrievable via /experiments
    exp_detail = client.get(f"/api/v1/experiments/{data1['experiment_id']}")
    assert exp_detail.status_code == 200
    detail_json = exp_detail.json()
    assert detail_json["name"] == "Tatkal Burst Trace #1"
    assert len(detail_json["hub_metrics"]) > 0


def test_experiments_crud_and_not_found(tmp_path: Path) -> None:
    client = _make_test_client(tmp_path)

    create_res = client.post(
        "/api/v1/experiments",
        json={
            "name": "Manual Experiment",
            "description": "Testing CRUD",
            "module": "cache",
            "seed": 55,
            "config": {"size_kb": 32},
        },
    )
    assert create_res.status_code == 201
    exp_id = create_res.json()["id"]

    list_res = client.get("/api/v1/experiments")
    assert list_res.status_code == 200
    assert list_res.json()["total"] == 1

    del_res = client.delete(f"/api/v1/experiments/{exp_id}")
    assert del_res.status_code == 204

    missing_res = client.get(f"/api/v1/experiments/{exp_id}")
    assert missing_res.status_code == 404


def test_simulation_websocket_handshake(tmp_path: Path) -> None:
    client = _make_test_client(tmp_path)
    with client.websocket_connect("/ws/simulation") as ws:
        ws.send_json({"type": "ping"})
        msg = ws.receive_json()
        assert msg["type"] == "pong"
        assert msg["status"] == "ready"
