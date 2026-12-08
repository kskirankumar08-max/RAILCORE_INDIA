from pathlib import Path
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.database import init_db
from app.main import create_app


def test_health_check(tmp_path: Path) -> None:
    db_file = tmp_path / "health_check.db"
    settings.sqlite_db_path = str(db_file)
    init_db(db_file)

    client = TestClient(create_app())
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["service"] == "railcore-india-backend"
    assert data["db_status"] == "ok"
    assert data["db_path"] == str(db_file)
