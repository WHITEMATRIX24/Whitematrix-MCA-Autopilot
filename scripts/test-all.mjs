import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error("Run using npm run test:all.");
const isolatedStorage = mkdtempSync(join(tmpdir(), "mca-tests-"));
const env = {
  ...process.env,
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://placeholder:placeholder@127.0.0.1:1/unused_test_db?schema=public&connect_timeout=1",
  JWT_SECRET: randomBytes(32).toString("hex"),
  REQUIRE_REAL_AUTH: "false",
  AI_PROVIDER: "",
  GEMINI_API_KEY: "",
  OPENAI_API_KEY: "",
  CLAMSCAN_PATH: "",
  ALLOW_MOCK_SCANNER: "false",
  LOCAL_STORAGE_PATH: isolatedStorage,
};
for (const workspace of ["schemas", "server", "frontend", "extension"]) {
  const result = spawnSync(process.execPath, [npmCli, "--workspace=@mca-autopilot/" + workspace, "test"], { stdio: "inherit", env });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
const python = spawnSync(".venv/bin/python", ["-m", "unittest"], { cwd: "backend", stdio: "inherit", env });
if (python.error) console.warn("Python tests skipped: backend/.venv is not set up. See README.md.");
else if (python.status !== 0) process.exit(python.status ?? 1);
