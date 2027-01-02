import "dotenv/config";
import { prisma } from "../src/db/prisma.js";
import { resetPassword, setAccountActive } from "../src/services/accounts.js";
import { secret } from "./secret.js";

const [action, emailArg] = process.argv.slice(2);
const email = emailArg?.trim().toLowerCase() ?? "";
try {
  if (action === "list") {
    const users = await prisma.user.findMany({ orderBy: { email: "asc" }, select: { email: true, fullName: true, role: true, isActive: true } });
    console.table(users);
  } else if (!email || !["reset", "activate", "deactivate"].includes(action ?? "")) {
    throw new Error("Usage: npm run account -- list | reset EMAIL | activate EMAIL | deactivate EMAIL");
  } else if (action === "reset") {
    await resetPassword({ email }, await secret());
    console.log("Password changed. Open sessions have ended:", email);
  } else {
    await setAccountActive({ email }, action === "activate");
    console.log(`Account ${action}d:`, email);
  }
} catch (error) { console.error(error instanceof Error ? error.message : "No change was made."); process.exitCode = 1; }
finally { await prisma.$disconnect(); }
