"""Health check endpoint reporting service and PostgreSQL status."""

from datetime import UTC, datetime

from fastapi import APIRouter, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.core.config import get_settings
from app.core.database import check_database_health

router = APIRouter(tags=["health"])


class HealthResponse(BaseModel):
    """Structured health check payload."""

    status: str
    app_name: str
    environment: str
    database: str
    database_detail: str
    ocr_provider: str
    ai_extraction_provider: str
    timestamp: datetime


@router.get("/health", response_model=HealthResponse)
def health_check() -> JSONResponse:
    """Verify API readiness and PostgreSQL connectivity."""
    settings = get_settings()
    db_ok, db_detail = check_database_health()

    payload = HealthResponse(
        status="ok" if db_ok else "degraded",
        app_name=settings.APP_NAME,
        environment=settings.APP_ENV,
        database="ok" if db_ok else "error",
        database_detail=db_detail if db_ok else "Database connection unavailable",
        ocr_provider=settings.OCR_PROVIDER,
        ai_extraction_provider=settings.AI_EXTRACTION_PROVIDER,
        timestamp=datetime.now(UTC),
    )
    http_status = status.HTTP_200_OK if db_ok else status.HTTP_503_SERVICE_UNAVAILABLE
    return JSONResponse(status_code=http_status, content=payload.model_dump(mode="json"))
