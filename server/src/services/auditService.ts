import type { Prisma } from "@prisma/client";
import { prisma } from "../db/prisma.js";

export interface AuditEventInput {
  actorUserId?: string | null;
  actorEmail?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  details?: Prisma.InputJsonValue;
}

/**
 * Append-only audit logger (application-level).
 * Intentionally exposes only `recordAuditEvent` (no update/delete operations).
 * Note: Database-level immutability (e.g. REVOKE UPDATE, DELETE or DB triggers
 * on `audit_logs`) is not yet enforced at the PostgreSQL role/DDL level.
 */
export async function recordAuditEvent(
  input: AuditEventInput,
  tx?: Prisma.TransactionClient,
) {
  const client = tx ?? prisma;
  return client.auditLog.create({
    data: {
      actorUserId: input.actorUserId ?? null,
      actorEmail: input.actorEmail ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      ipAddress: input.ipAddress ?? null,
      details: input.details,
    },
  });
}
