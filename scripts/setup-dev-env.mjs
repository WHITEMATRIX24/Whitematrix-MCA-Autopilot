import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const rootEnv = resolve(root, ".env");
const serverEnv = resolve(root, "server/.env");

if (existsSync(rootEnv) || existsSync(serverEnv)) {
  if (existsSync(rootEnv) && existsSync(serverEnv)) {
    console.log("Environment files already exist. Left both unchanged.");
    process.exit(0);
  }
  console.error("An environment file already exists. Left all configuration unchanged. Configure the missing file manually with matching local database settings.");
  process.exit(1);
}
const password = randomBytes(24).toString("hex");
const jwtSecret = randomBytes(32).toString("hex");
const legacySecret = randomBytes(32).toString("hex");
const database = "mca_autopilot_dev";
const databaseUrl = "postgresql://roc_admin:" + password + "@127.0.0.1:5432/" + database;
const rootContents = [
  "# Local development only; never commit this file.",
  "POSTGRES_HOST=127.0.0.1", "POSTGRES_PORT=5432", "POSTGRES_USER=roc_admin",
  "POSTGRES_PASSWORD=" + password, "POSTGRES_DB=" + database,
  "APP_NAME=MCA Autopilot", "APP_ENV=development", "DEBUG=true",
  "API_V1_PREFIX=/api/v1", "SECRET_KEY=" + legacySecret, "ACCESS_TOKEN_EXPIRE_MINUTES=60",
  "ALGORITHM=HS256", "DATABASE_URL=" + databaseUrl, "STORAGE_BACKEND=local",
  "LOCAL_STORAGE_PATH=./storage/documents", "MAX_UPLOAD_SIZE_MB=25",
  "OCR_PROVIDER=mock", "AI_EXTRACTION_PROVIDER=mock", 'CORS_ORIGINS=["http://localhost:5173"]', ""
].join("\n");
const serverContents = [
  "# Local development only; never commit this file.",
  "NODE_ENV=development", "HOST=127.0.0.1", "PORT=4000",
  "API_V1_PREFIX=/api/v1", "DATABASE_URL=" + databaseUrl + "?schema=public",
  "JWT_SECRET=" + jwtSecret, "JWT_EXPIRES_IN_SECONDS=3600",
  "LOCAL_STORAGE_PATH=./storage/documents", "MAX_UPLOAD_SIZE_MB=25",
  "ALLOW_MOCK_SCANNER=true", "USE_SYNTHETIC_POC_DATA=false",
  "CORS_ORIGINS=http://localhost:5173", ""
].join("\n");
writeFileSync(rootEnv, rootContents, { flag: "wx", mode: 0o600 });
writeFileSync(serverEnv, serverContents, { flag: "wx", mode: 0o600 });
console.log("Created local .env and server/.env with unique development secrets. No existing files overwritten.");
