import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { signJwt } from "../src/middleware/auth.js";

describe("Company Management API Validation & RBAC", () => {
  const app = createApp();
  const caToken = signJwt({
    sub: "00000000-0000-4000-8000-000000000001",
    email: "ca.partner@placeholder.example",
    role: "ca_partner",
  });
  const reviewerToken = signJwt({
    sub: "00000000-0000-4000-8000-000000000002",
    email: "reviewer@placeholder.example",
    role: "reviewer",
  });

  it("rejects unauthenticated company lists and creation", async () => {
    const res = await request(app).post("/api/v1/companies").send({});
    expect(res.status).toBe(401);
    await request(app).get("/api/v1/companies").expect(401);
  });

  it("rejects reviewer role from creating or archiving companies", async () => {
    const createRes = await request(app)
      .post("/api/v1/companies")
      .set("Authorization", `Bearer ${reviewerToken}`)
      .send({ name: "Test Co", cin: "U72900MH2020PTC000001" });
    expect(createRes.status).toBe(403);

    const archiveRes = await request(app)
      .post("/api/v1/companies/11111111-1111-4111-8111-111111111111/archive")
      .set("Authorization", `Bearer ${reviewerToken}`);
    expect(archiveRes.status).toBe(403);
  });

  it("validates CIN and PAN formats before touching PostgreSQL", async () => {
    const badCin = await request(app)
      .post("/api/v1/companies")
      .set("Authorization", `Bearer ${caToken}`)
      .send({ name: "Valid Company Name", cin: "BAD_CIN" });
    expect(badCin.status).toBe(400);
    expect(badCin.body.error).toContain("Invalid CIN format");

    const badPan = await request(app)
      .post("/api/v1/companies")
      .set("Authorization", `Bearer ${caToken}`)
      .send({
        name: "Valid Company Name",
        cin: "U72900MH2020PTC000001",
        pan: "INVALID",
      });
    expect(badPan.status).toBe(400);
    expect(badPan.body.error).toContain("Invalid PAN format");
  });
});
