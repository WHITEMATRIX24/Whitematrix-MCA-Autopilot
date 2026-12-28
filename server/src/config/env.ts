import dotenv from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const envPath =
  process.env.DOTENV_CONFIG_PATH ||
  resolve(dirname(fileURLToPath(import.meta.url)), "../../.env");
dotenv.config({ path: envPath });

export interface ServerConfig {
  nodeEnv: string;
  port: number;
  apiV1Prefix: string;
  databaseUrl: string;
  jwtSecret: string;
  jwtExpiresInSeconds: number;
  corsOrigins: string[];
  allowMockScanner: boolean;
  useSyntheticPocData: boolean;
}

export function loadConfig(): ServerConfig {
  const nodeEnv = process.env.NODE_ENV ?? "development";
  const allowMockScanner = process.env.ALLOW_MOCK_SCANNER === "true";
  const useSyntheticPocData = process.env.USE_SYNTHETIC_POC_DATA === "true";

  if (nodeEnv !== "test" && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || /change.me|dev.only/i.test(process.env.JWT_SECRET))) {
    throw new Error("Production requires a strong JWT_SECRET, at least 32 characters.");
  }
  if (nodeEnv === "production" && allowMockScanner) {
    throw new Error("ALLOW_MOCK_SCANNER cannot be enabled in production.");
  }
  if (nodeEnv !== "test" && useSyntheticPocData) {
    throw new Error("USE_SYNTHETIC_POC_DATA cannot be enabled in production.");
  }

  return {
    nodeEnv,
    port: Number(process.env.PORT ?? 4000),
    apiV1Prefix: process.env.API_V1_PREFIX ?? "/api/v1",
    databaseUrl: process.env.DATABASE_URL ?? "",
    jwtSecret: process.env.JWT_SECRET ?? "dev-only-insecure-secret-change-in-production",
    jwtExpiresInSeconds: Number(process.env.JWT_EXPIRES_IN_SECONDS ?? 3600),
    corsOrigins: (process.env.CORS_ORIGINS ?? "http://localhost:5173")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    allowMockScanner,
    useSyntheticPocData,
  };
}
