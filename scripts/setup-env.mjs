// Writes server/.env for `npm start`, with its own random secret. An existing file is never changed.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const data = fileURLToPath(new URL("../.mca-data", import.meta.url));
const clamscan = spawnSync("sh", ["-c", "command -v clamscan"], { encoding: "utf8" }).stdout.trim();
const contents = `# This computer only. Never commit this file. See server/.env.example for every setting.
NODE_ENV=development
DATABASE_URL="postgresql://mca_runtime@localhost:56550/mca_autopilot?host=${encodeURIComponent(data)}"
JWT_SECRET=${randomBytes(32).toString("hex")}
LOCAL_STORAGE_PATH="${data}/files"
CLAMSCAN_PATH="${clamscan}"
REQUIRE_REAL_AUTH=true
ALLOW_ACCOUNT_REQUESTS=false
`;
try {
  writeFileSync(new URL("../server/.env", import.meta.url), contents, { flag: "wx", mode: 0o600 });
  console.log("Created server/.env.");
  if (!clamscan) console.warn("ClamAV was not found, so uploads will stay quarantined. Install it and set CLAMSCAN_PATH in server/.env.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log("server/.env already exists. Left unchanged.");
}
