"""Tests for JWT/RBAC security utilities and local document storage."""

from pathlib import Path

import pytest
from fastapi import HTTPException

from app.core.security import (
    UserRole,
    create_access_token,
    decode_access_token,
    hash_password,
    require_roles,
    verify_password,
)
from app.core.storage import LocalStorageProvider, sanitize_filename


def test_password_hashing_and_verification() -> None:
    hashed = hash_password("SyntheticPass#2026")
    assert hashed != "SyntheticPass#2026"
    assert verify_password("SyntheticPass#2026", hashed) is True
    assert verify_password("WrongPass", hashed) is False


def test_jwt_round_trip_and_rbac() -> None:
    token = create_access_token(subject="user-123", role=UserRole.CA_PARTNER)
    payload = decode_access_token(token)
    assert payload.sub == "user-123"
    assert payload.role == UserRole.CA_PARTNER

    checker = require_roles(UserRole.ADMIN, UserRole.CA_PARTNER)
    assert checker(payload).sub == "user-123"

    admin_only = require_roles(UserRole.ADMIN)
    with pytest.raises(HTTPException) as exc:
        admin_only(payload)
    assert exc.value.status_code == 403


def test_local_storage_sanitization_and_integrity(tmp_path: Path) -> None:
    storage = LocalStorageProvider(str(tmp_path))
    assert sanitize_filename("../../etc/passwd") == "passwd"

    key, checksum = storage.save("company-1", "sample balance sheet.pdf", b"PDF-CONTENT")
    assert key.startswith("company-1/")
    assert len(checksum) == 64
    assert storage.read(key) == b"PDF-CONTENT"

    storage.delete(key)
    with pytest.raises(FileNotFoundError):
        storage.read(key)
