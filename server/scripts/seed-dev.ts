import "dotenv/config";
import { randomBytes } from "node:crypto";
import { prisma } from "../src/db/prisma.js";
import { hashPassword } from "../src/services/passwordService.js";

async function main() {
  const raw = process.env.DATABASE_URL;
  const target = raw ? new URL(raw) : null;
  // Refuse any non-dedicated database, including the original developer database.
  if (process.env.NODE_ENV !== "development" || !target ||
      !["localhost", "127.0.0.1"].includes(target.hostname) ||
      target.pathname !== "/mca_autopilot_dev") {
    throw new Error("Refusing seed: only the dedicated local mca_autopilot_dev development database is permitted.");
  }
  const id = "00000000-0000-4000-8000-000000000001";
  const email = "poc-ca@placeholder.example";
  // Deliberately unknown random password; development POC token is the test mechanism.
  const hashedPassword = await hashPassword(randomBytes(32).toString("hex"));
  await prisma.user.upsert({
    where: { id },
    update: {},
    create: { id, email, fullName: "Synthetic Development CA", role: "ca_partner", hashedPassword },
  });
  const cin = "U72900MH2020PTC000001";
  await prisma.company.upsert({
    where: { cin },
    update: {},
    create: { cin, name: "Placeholder Tech Solutions Private Limited", companyType: "Private Limited" },
  });
  console.log("Synthetic developer user and placeholder company available. Existing rows left unchanged.");
}
main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "Dev seed failed");
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
