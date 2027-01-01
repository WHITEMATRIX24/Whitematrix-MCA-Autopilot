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

/** Adds one audit row. The runtime database login cannot change or delete rows (server/scripts/runtime.sql). */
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
