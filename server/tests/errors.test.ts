import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import { signJwt } from "../src/middleware/auth.js";

const admin = "Bearer " + signJwt({ sub: "00000000-0000-4000-8000-0000000000aa", email: "admin@example.test", role: "admin" });
const realAuth = process.env.REQUIRE_REAL_AUTH;
afterEach(() => {
  process.env.REQUIRE_REAL_AUTH = realAuth;
  vi.restoreAllMocks();
});

it("answers bad requests with a plain JSON message, never a stack trace", async () => {
  const app = createApp();
  const unknown = await request(app).get("/api/v1/nothing-here").expect(404);
  expect(unknown.body.error).toBe("Not found.");
  const broken = await request(app).post("/api/v1/auth/login").set("Content-Type", "application/json").send("{broken").expect(400);
  expect(broken.body.error).toBe("The request could not be read.");
  const origin = await request(app).get("/api/v1/health").set("Origin", "https://elsewhere.example").expect(403);
  expect(origin.body.error).toBe("This website may not use this server.");
  for (const res of [unknown, broken, origin]) expect(res.text).not.toMatch(/node_modules|\.ts:/);
});

it("does not sign people out, or quote internals, when the database is down", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const down = Object.assign(new Error("Can't reach database server at /private/path"), { code: "P1001" });
  const broken = { findUnique: () => Promise.reject(down), findFirst: () => Promise.reject(down), findMany: () => Promise.reject(down) };
  vi.spyOn(prisma, "user", "get").mockReturnValue(broken as never);
  vi.spyOn(prisma, "company", "get").mockReturnValue(broken as never);

  process.env.REQUIRE_REAL_AUTH = "true";
  const session = await request(createApp()).get("/api/v1/companies").set("Authorization", admin);
  expect([session.status, session.body.error]).toEqual([503, "The server can't reach its database. Try again shortly."]);

  process.env.REQUIRE_REAL_AUTH = "false";
  const list = await request(createApp()).get("/api/v1/companies").set("Authorization", admin);
  expect([list.status, list.body.error]).toEqual([500, "Failed to load companies."]);
  const company = await request(createApp()).get("/api/v1/companies/11111111-1111-4111-8111-111111111111/facts").set("Authorization", admin);
  expect(company.status).toBe(503);
});
