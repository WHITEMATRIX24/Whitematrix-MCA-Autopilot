"""Modular interfaces for document parsing, OCR, and AI extraction."""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True)
class ParsedPage:
    """Represents a single page or worksheet extracted from a source document."""

    page_number: int
    text: str
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class ExtractionCandidate:
    """Structured field candidate produced by an AI extraction provider."""

    field_key: str
    field_label: str
    section: str
    value: str | None
    data_type: str
    confidence_score: float
    source_page: int | None
    source_snippet: str | None = None
    source_metadata: dict[str, Any] = field(default_factory=dict)


class DocumentParser(ABC):
    """Interface for file-format parsers (PDF, DOCX, XLSX)."""

    @abstractmethod
    def parse(self, content: bytes, filename: str) -> list[ParsedPage]:
        """Parse raw document bytes into page-indexed text blocks."""


class OCRProvider(ABC):
    """Pluggable OCR provider interface for scanned PDFs/images."""

    @abstractmethod
    def extract_text(self, content: bytes, filename: str) -> list[ParsedPage]:
        """Perform OCR and return page-indexed text."""


class AIExtractor(ABC):
    """Pluggable AI extraction interface for mapping parsed pages to ROC fields."""

    @abstractmethod
    def extract_fields(
        self,
        form_type: str,
        pages: list[ParsedPage],
        document_id: str,
    ) -> list[ExtractionCandidate]:
        """Extract structured ROC fields with page-level source references."""
