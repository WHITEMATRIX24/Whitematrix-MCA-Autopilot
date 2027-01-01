import { it, expect } from "vitest";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import { signJwt } from "../src/middleware/auth.js";
it.skipIf(process.env.MCA_TEMP_DB !== "yes")(
  "isolates companies, verifies master revisions and preserves history",
  async () => {
    const app = createApp();
    async function account(role: "ca_partner" | "ca_associate") {
      const user = await prisma.user.create({
        data: {
          email: randomUUID() + "@example.test",
          role,
          fullName: "Test",
          hashedPassword: "unused",
        },
      });
      return {
        email: user.email,
        auth: "Bearer " + signJwt({ role, email: user.email, sub: user.id }),
      };
    }
    const ca = await account("ca_partner"),
      staff = await account("ca_associate");
    const r = await request(app)
      .post("/api/v1/companies")
      .set("Authorization", ca.auth)
      .send({ name: "Synthetic Co", cin: "U72900MH2020PTC000002" })
      .expect(201);
    const base = "/api/v1/companies/" + r.body.company.id;
    const post = (body: object, auth = ca.auth) =>
      request(app)
        .post(base + "/master")
        .set("Authorization", auth)
        .send(body);
    for (const path of [
      "/master",
      "/facts",
      "/documents",
      "/extraction-review",
      "/approved-filing-snapshot?financialYear=2025-26",
    ])
      await request(app)
        .get(base + path)
        .set("Authorization", staff.auth)
        .expect(404);
    await post({ action: "grant", email: staff.email }).expect(200);
    await post({ action: "year", label: "2025-27" }).expect(400);
    await post({ action: "year", label: "2025-26" }).expect(200);
    const draft = {
      action: "propose",
      data: {
        kind: "director",
        din: "00000123",
        directorName: "Sample",
        designation: "Director",
      },
      base: 0,
      effectiveFrom: "2024-05-01",
      reason: "Signed record",
    };
    const { body } = await post(draft, staff.auth).expect(200);
    await post({ action: "verify", id: body.id }, staff.auth).expect(403);
    await post({ action: "verify", id: body.id }).expect(200);
    await post(draft).expect(409);
    const next = await post({
      ...draft,
      base: 1,
      effectiveTo: "2026-03-31",
    }).expect(200);
    await post({ action: "verify", id: next.body.id }).expect(200);
    const master = await request(app)
      .get(base + "/master")
      .set("Authorization", ca.auth)
      .expect(200);
    expect(master.body.master.map((m: any) => m.status)).toEqual([
      "verified",
      "superseded",
    ]);
    await post({ action: "revoke", email: staff.email }).expect(200);
    await request(app)
      .get(base + "/master")
      .set("Authorization", staff.auth)
      .expect(404);
  },
);
