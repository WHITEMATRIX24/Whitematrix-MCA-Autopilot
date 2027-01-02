import type { Prisma, UserRole } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { recordAuditEvent } from "./auditService.js";
import { hashPassword } from "./passwordService.js";

/** An inactive account that was blocked or declined, rather than one waiting for its first approval. */
export const DEACTIVATED = "account.deactivate";

type Actor = { id: string; email: string };
type Who = { id: string } | { email: string };
/** The command line has no signed-in person. */
const recordedAs = (actor?: Actor) => actor ? { actorUserId: actor.id, actorEmail: actor.email } : { actorEmail: "server operator" };

async function change(where: Who, action: string, data: { isActive: boolean } | { hashedPassword: string }, actor?: Actor) {
  await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where });
    if (!user) throw new Error("No account uses that email.");
    await tx.user.update({ where: { id: user.id }, data });
    await recordAuditEvent({ ...recordedAs(actor), action, resourceType: "user", resourceId: user.id }, tx);
  });
}

// Both end the person's open sessions: requireAuth refuses a token older than the last change to the account.
export const setAccountActive = (who: Who, isActive: boolean, actor?: Actor) =>
  change(who, isActive ? "account.activate" : DEACTIVATED, { isActive }, actor);
export const resetPassword = async (who: Who, password: string, actor?: Actor) =>
  change(who, "account.password_reset", { hashedPassword: await hashPassword(password) }, actor);

export async function listAccounts() {
  const [users, blocked] = await Promise.all([
    prisma.user.findMany({ select: { id: true, email: true, fullName: true, role: true, isActive: true }, orderBy: [{ fullName: "asc" }, { email: "asc" }] }),
    prisma.auditLog.findMany({ where: { action: DEACTIVATED }, select: { resourceId: true }, distinct: ["resourceId"] }),
  ]);
  const known = new Set(blocked.map((b) => b.resourceId));
  return users.map((user) => ({ ...user, waiting: !user.isActive && !known.has(user.id) }));
}

export const hasAdministrator = async (db: Prisma.TransactionClient = prisma) =>
  (await db.user.count({ where: { role: "admin", isActive: true } })) > 0;

export interface NewAccount { email: string; fullName: string; hashedPassword: string; role: UserRole }

/** Makes this person the administrator, unless there is one already. */
export const createFirstAdministrator = (account: NewAccount) => prisma.$transaction(async (tx) => {
  // One at a time, so two people pressing the button together cannot both become administrator.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(56550)`;
  if (await hasAdministrator(tx)) return "exists" as const;
  if (await tx.user.findUnique({ where: { email: account.email } })) return "email_taken" as const;
  const user = await tx.user.create({ data: { ...account, role: "admin" } });
  await recordAuditEvent({ actorUserId: user.id, actorEmail: user.email, action: "account.first_admin", resourceType: "user", resourceId: user.id }, tx);
  return "created" as const;
});
