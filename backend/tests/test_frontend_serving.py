from fastapi.testclient import TestClient

from app import main as main_module


def _client_with_frontend(tmp_path, monkeypatch) -> TestClient:
    index = tmp_path / "index.html"
    index.write_text("<!doctype html><div id='root'></div>", encoding="utf-8")

    assets = tmp_path / "assets"
    assets.mkdir()
    (assets / "app.js").write_text("window.__RAILCORE__ = true;", encoding="utf-8")

    monkeypatch.setattr(main_module, "FRONTEND_DIST", tmp_path)
    return TestClient(main_module.create_app())


def test_frontend_root_serves_built_index(tmp_path, monkeypatch) -> None:
    client = _client_with_frontend(tmp_path, monkeypatch)

    response = client.get("/")

    assert response.status_code == 200
    assert 'id=\'root\'' in response.text


def test_react_client_route_falls_back_to_index(tmp_path, monkeypatch) -> None:
    client = _client_with_frontend(tmp_path, monkeypatch)

    response = client.get("/cache")

    assert response.status_code == 200
    assert 'id=\'root\'' in response.text


def test_frontend_assets_are_served_from_dist(tmp_path, monkeypatch) -> None:
    client = _client_with_frontend(tmp_path, monkeypatch)

    response = client.get("/assets/app.js")

    assert response.status_code == 200
    assert response.text == "window.__RAILCORE__ = true;"


def test_unknown_api_path_remains_a_404_not_spa_html(tmp_path, monkeypatch) -> None:
    client = _client_with_frontend(tmp_path, monkeypatch)

    response = client.get("/api/v1/not-a-real-endpoint")

    assert response.status_code == 404
    assert response.json() == {"detail": "Not Found"}
