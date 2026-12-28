import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();

export async function checkDatabaseHealth(): Promise<{ ok: boolean; detail: string }> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true, detail: "connected" };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Database connection error";
    return { ok: false, detail: message };
  }
}
