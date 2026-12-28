"""Secure, pluggable document storage abstraction."""

import hashlib
import re
from abc import ABC, abstractmethod
from pathlib import Path
from uuid import uuid4

from app.core.config import get_settings

_SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._-]+")


def sanitize_filename(filename: str) -> str:
    """Strip directory traversal and unsafe characters from an uploaded filename."""
    base = Path(filename).name
    cleaned = _SAFE_FILENAME_RE.sub("_", base).strip("._")
    return cleaned or f"document_{uuid4().hex[:8]}"


def compute_sha256(data: bytes) -> str:
    """Compute SHA-256 hex digest for tamper-evident file integrity tracking."""
    return hashlib.sha256(data).hexdigest()


class StorageProvider(ABC):
    """Abstract storage interface so local disk can be swapped for S3/GCS later."""

    @abstractmethod
    def save(self, company_id: str, filename: str, content: bytes) -> tuple[str, str]:
        """Persist bytes and return (storage_key, sha256_checksum)."""

    @abstractmethod
    def read(self, storage_key: str) -> bytes:
        """Read bytes back from storage."""

    @abstractmethod
    def delete(self, storage_key: str) -> None:
        """Delete a stored object if it exists."""


class LocalStorageProvider(StorageProvider):
    """Company-scoped local filesystem storage with path-traversal protection."""

    def __init__(self, base_path: str) -> None:
        self.base_dir = Path(base_path).resolve()
        self.base_dir.mkdir(parents=True, exist_ok=True)

    def _resolve_safe(self, storage_key: str) -> Path:
        target = (self.base_dir / storage_key).resolve()
        if not target.is_relative_to(self.base_dir):
            raise ValueError("Resolved storage path escapes configured root directory.")
        return target

    def save(self, company_id: str, filename: str, content: bytes) -> tuple[str, str]:
        safe_name = sanitize_filename(filename)
        unique_name = f"{uuid4().hex}_{safe_name}"
        storage_key = f"{company_id}/{unique_name}"
        target = self._resolve_safe(storage_key)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
        return storage_key, compute_sha256(content)

    def read(self, storage_key: str) -> bytes:
        target = self._resolve_safe(storage_key)
        return target.read_bytes()

    def delete(self, storage_key: str) -> None:
        target = self._resolve_safe(storage_key)
        if target.exists():
            target.unlink()


def get_storage_provider() -> StorageProvider:
    """Factory returning the configured storage provider."""
    settings = get_settings()
    if settings.STORAGE_BACKEND == "local":
        return LocalStorageProvider(settings.LOCAL_STORAGE_PATH)
    raise ValueError(f"Unsupported STORAGE_BACKEND: {settings.STORAGE_BACKEND}")
