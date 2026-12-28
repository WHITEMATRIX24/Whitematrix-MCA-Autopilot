"""Extracted field model with full source-document and page traceability."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


class ExtractedField(Base):
    """Individual extracted ROC field linked to its source document, page, and validation state."""

    __tablename__ = "extracted_fields"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    filing_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("filings.id", ondelete="CASCADE"), nullable=False, index=True
    )
    source_document_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("documents.id", ondelete="SET NULL"), nullable=True, index=True
    )
    field_key: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    field_label: Mapped[str] = mapped_column(String(255), nullable=False)
    section: Mapped[str] = mapped_column(String(128), nullable=False, default="General")
    data_type: Mapped[str] = mapped_column(String(32), nullable=False, default="string")

    extracted_value: Mapped[str | None] = mapped_column(Text, nullable=True)
    verified_value: Mapped[str | None] = mapped_column(Text, nullable=True)
    confidence_score: Mapped[float | None] = mapped_column(Float, nullable=True)

    # Traceability to original document and page/sheet
    source_page: Mapped[int | None] = mapped_column(Integer, nullable=True)
    source_reference: Mapped[dict | None] = mapped_column(JSONB, nullable=True)

    # Deterministic validation (separate from AI extraction)
    validation_status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="pending", index=True
    )
    validation_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    # CA human-in-the-loop review
    review_status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="pending", index=True
    )
    reviewed_by_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    filing = relationship("Filing", back_populates="extracted_fields")
    source_document = relationship("Document", back_populates="extracted_fields")
