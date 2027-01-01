import { prisma } from "../db/prisma.js";
import { recordAuditEvent } from "./auditService.js";
import { hashPassword } from "./passwordService.js";

/** An inactive account whose holder left, rather than one waiting for its first approval. */
export const DEACTIVATED = "account.deactivate";

async function change(email: string, action: string, data: { isActive: boolean } | { hashedPassword: string }) {
  await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { email } });
    if (!user) throw new Error("No account uses that email.");
    await tx.user.update({ where: { id: user.id }, data });
    await recordAuditEvent({ actorEmail: "server operator", action, resourceType: "user", resourceId: user.id }, tx);
  });
}

// Both end the person's open sessions: requireAuth refuses a token older than the last change to the account.
export const setAccountActive = (email: string, isActive: boolean) =>
  change(email, isActive ? "account.activate" : DEACTIVATED, { isActive });
export const resetPassword = async (email: string, password: string) =>
  change(email, "account.password_reset", { hashedPassword: await hashPassword(password) });
