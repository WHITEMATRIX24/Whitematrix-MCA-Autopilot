import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { ArchivedResourceError, assertCompanyNotArchived } from "../src/services/archivalGuard.js";

describe("GET /api/v1/health", () => {
  it("returns 200 and supported forms when database is healthy", async () => {
    const app = createApp({
      dbHealthCheck: async () => ({ ok: true, detail: "connected" }),
    });

    const res = await request(app).get("/api/v1/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.database).toBe("ok");
    expect(res.body.supportedForms).toEqual(["DIR-12", "AOC-4", "MGT-7", "MGT-7A"]);
  });

  it("returns 503 when database is unavailable", async () => {
    const app = createApp({
      dbHealthCheck: async () => ({ ok: false, detail: "connection refused" }),
    });

    const res = await request(app).get("/api/v1/health");
    expect(res.status).toBe(503);
    expect(res.body.status).toBe("degraded");
    expect(res.body.database).toBe("error");
  });
});

describe("Archival Guard", () => {
  it("allows active companies and blocks archived companies", () => {
    expect(() => assertCompanyNotArchived({ id: "c1", archivedAt: null })).not.toThrow();
    expect(() =>
      assertCompanyNotArchived({ id: "c2", archivedAt: new Date() }),
    ).toThrowError(ArchivedResourceError);
  });
});
