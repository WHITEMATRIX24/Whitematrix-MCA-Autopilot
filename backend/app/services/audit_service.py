"""Audit logging service for recording security and compliance events."""

import uuid

from sqlalchemy.orm import Session

from app.models.audit_log import AuditLog


def record_audit_event(
    db: Session,
    *,
    action: str,
    resource_type: str,
    resource_id: str | None = None,
    actor_user_id: uuid.UUID | None = None,
    actor_email: str | None = None,
    ip_address: str | None = None,
    details: dict | None = None,
) -> AuditLog:
    """Append an immutable audit log entry to the current database session."""
    entry = AuditLog(
        actor_user_id=actor_user_id,
        actor_email=actor_email,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        ip_address=ip_address,
        details=details,
    )
    db.add(entry)
    db.flush()
    return entry
