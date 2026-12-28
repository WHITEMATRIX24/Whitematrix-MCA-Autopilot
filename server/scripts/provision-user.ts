import "dotenv/config";
import { prisma } from "../src/db/prisma.js";
import { hashPassword } from "../src/services/passwordService.js";
import { stdin, stdout } from "node:process";

const [emailArg, roleArg, ...names] = process.argv.slice(2);
const email = emailArg?.trim().toLowerCase();
const role = roleArg as "admin" | "ca_partner" | "ca_associate" | "reviewer";
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !["admin","ca_partner","ca_associate","reviewer"].includes(role) || !names.length) {
  console.error("Usage: npm run provision:user -- staff@example.com ca_associate Full Name");
  process.exit(1);
}
if (!stdin.isTTY) { console.error("Run in a private interactive terminal."); process.exit(1); }
// Read the password directly from the terminal without echo or shell history.
async function secret(): Promise<string> {
  stdout.write("Password (min 12 characters): ");
  const input = await new Promise<string>((resolve, reject) => {
    let value = "";
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding("utf8");
    const finish = (err?: Error) => {
      stdin.removeListener("data", onData); stdin.setRawMode(false); stdin.pause(); stdout.write("\n");
      if (err) reject(err); else resolve(value);
    };
    function onData(chunk: string) {
      for (const character of chunk) {
        if (character === "\u0003") { finish(new Error("Cancelled")); return; }
        if (character === "\r" || character === "\n") { finish(); return; }
        if (character === "\u007f" || character === "\b") value = value.slice(0,-1);
        else if (character >= " ") value += character;
      }
    }
    stdin.on("data", onData);
  });
  return input;
}
try {
  if (await prisma.user.findUnique({ where: { email } })) throw new Error("Account exists. No changes made.");
  const password = await secret();
  const hashedPassword = await hashPassword(password);
  await prisma.user.create({ data: { email, role, fullName: names.join(" "), hashedPassword } });
  console.log("Staff account created:", email);
} catch (error) { console.error(error instanceof Error ? error.message : "Could not create account"); process.exitCode = 1; }
finally { await prisma.$disconnect(); }
