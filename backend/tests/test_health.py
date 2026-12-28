"""Tests for the /api/v1/health endpoint."""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_returns_200_when_database_is_up(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.api.v1.health.check_database_health",
        lambda: (True, "connected"),
    )
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["database"] == "ok"
    assert body["ocr_provider"] == "mock"
    assert body["ai_extraction_provider"] == "mock"


def test_health_returns_503_when_database_is_down(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.api.v1.health.check_database_health",
        lambda: (False, "connection refused"),
    )
    response = client.get("/api/v1/health")
    assert response.status_code == 503
    body = response.json()
    assert body["status"] == "degraded"
    assert body["database"] == "error"
