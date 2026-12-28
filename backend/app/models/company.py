"""Company entity model."""

import uuid
from datetime import UTC, date, datetime

from sqlalchemy import Date, DateTime, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


class Company(Base):
    """Client company managed by the Chartered Accountancy firm."""

    __tablename__ = "companies"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    cin: Mapped[str] = mapped_column(String(21), unique=True, nullable=False, index=True)
    pan: Mapped[str | None] = mapped_column(String(10), nullable=True)
    company_type: Mapped[str] = mapped_column(String(64), nullable=False, default="Private Limited")
    incorporation_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    financial_year_end: Mapped[str] = mapped_column(String(16), nullable=False, default="03-31")
    registered_address: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
        nullable=False,
    )

    documents = relationship("Document", back_populates="company", cascade="all, delete-orphan")
    filings = relationship("Filing", back_populates="company", cascade="all, delete-orphan")
