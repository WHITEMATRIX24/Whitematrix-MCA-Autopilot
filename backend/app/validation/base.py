"""Deterministic financial and completeness validation interfaces."""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class ValidationIssue:
    """Deterministic validation result for a single field or cross-field rule."""

    field_key: str
    status: str  # "valid" | "missing" | "warning"
    message: str | None = None


class DeterministicValidator(ABC):
    """Rule-based validator kept strictly separate from AI extraction."""

    @abstractmethod
    def validate_filing(
        self,
        form_type: str,
        fields: dict[str, Any],
    ) -> list[ValidationIssue]:
        """Run deterministic checks (required fields, totals, formats) and return issues."""
