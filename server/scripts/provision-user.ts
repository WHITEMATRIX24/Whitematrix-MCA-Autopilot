import "dotenv/config";
import { prisma } from "../src/db/prisma.js";
import { hashPassword } from "../src/services/passwordService.js";
import { secret } from "./secret.js";

const [emailArg, roleArg, ...names] = process.argv.slice(2);
const email = emailArg?.trim().toLowerCase();
const role = roleArg as "admin" | "ca_partner" | "ca_associate" | "reviewer";
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !["admin","ca_partner","ca_associate","reviewer"].includes(role) || !names.length) {
  console.error("Usage: npm run provision:user -- staff@example.com ca_associate Full Name");
  process.exit(1);
}
try {
  if (await prisma.user.findUnique({ where: { email } })) throw new Error("Account exists. No changes made.");
  const password = await secret();
  const hashedPassword = await hashPassword(password);
  await prisma.user.create({ data: { email, role, fullName: names.join(" "), hashedPassword } });
  console.log("Staff account created:", email);
} catch (error) { console.error(error instanceof Error ? error.message : "Could not create account"); process.exitCode = 1; }
finally { await prisma.$disconnect(); }
