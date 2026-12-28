import express from "express";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import { hashPassword } from "../src/services/passwordService.js";
import { pilot } from "./pilot.js";

const root = join(process.cwd(), ".mca-pilot");
const [db] = await prisma.$queryRaw<
  { ok: boolean }[]
>`SELECT current_database()='mca_prototype'
 AND current_user='mca_runtime' AND NOT has_table_privilege('filing_checks','UPDATE,DELETE,TRUNCATE') AS ok`;
if (!db.ok || process.env.PGHOST !== root)
  throw Error("Private pilot cluster required");
const app = createApp();
app.use(express.static(join(root, "ui")));
const server = app.listen(4188, "127.0.0.1");
await once(server, "listening");
try {
  const email = "partner@example.test",
    file = join(root, "login.txt");
  if (!(await prisma.user.findUnique({ where: { email } }))) {
    const password = randomBytes(20).toString("base64url");
    await writeFile(file, email + "\n" + password + "\n", {
      mode: 0o600,
      flag: "wx",
    });
    await prisma.user.create({
      data: {
        email,
        role: "ca_partner",
        fullName: "Synthetic CA",
        hashedPassword: await hashPassword(password),
      },
    });
  }
  const password = (await readFile(file, "utf8")).trim().split("\n")[1];
  const base = "http://127.0.0.1:4188/api/v1";
  const login = await fetch(base + "/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!login.ok) throw Error("Local sign-in failed");
  const { accessToken } = (await login.json()) as { accessToken: string };
  if (!(await prisma.company.count()))
    await pilot(base, accessToken, join(root, "sample"));
  const filing = await prisma.filing.findFirstOrThrow({
    where: { formType: "AOC-4" },
    include: { checks: { take: 1, orderBy: { revision: "desc" } } },
  });
  console.log(
    "Pilot ready at http://127.0.0.1:4188 · credentials in .mca-pilot/login.txt",
  );
  console.log(
    "Documents",
    await prisma.document.count(),
    "revision",
    filing.checks[0].revision,
    "issues",
    filing.checks[0].automated,
  );
} catch (error) {
  server.close();
  await prisma.$disconnect();
  throw error;
}
