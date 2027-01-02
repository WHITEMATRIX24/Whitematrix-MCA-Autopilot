import request from "supertest";
import { expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import { signJwt } from "../src/middleware/auth.js";
import { VALID_CIN, baseValidCandidates } from "./aocFixture.js";

it.skipIf(process.env.MCA_TEMP_DB !== "yes")(
  "carries an employee correction through validation, both approvals and the final snapshot",
  async () => {
    const financialYear = "2025-26";
    // Another suite may already own the fixture CIN in this shared database.
    const cin = VALID_CIN.replace("000099", "000077");
    const app = createApp();
    const company = await prisma.company.create({ data: { name: "Correction Sample", cin } });
    const login = async (role: "ca_associate" | "ca_partner") => {
      const email = `correction-${role}@example.test`;
      const user = await prisma.user.create({ data: { email, fullName: role, role, hashedPassword: "unused" } });
      await prisma.companyAccess.create({ data: { companyId: company.id, userId: user.id } });
      return "Bearer " + signJwt({ sub: user.id, email, role });
    };
    const employee = await login("ca_associate");
    const partner = await login("ca_partner");
    const filing = await prisma.filing.create({
      data: { companyId: company.id, formType: "AOC-4", formVersion: "v3-2025.07", financialYear, status: "in_review" },
    });
    await prisma.extractionCandidate.createMany({
      data: baseValidCandidates().map((c) => ({
        companyId: company.id, filingId: filing.id, fieldKey: c.fieldKey,
        extractedValue: c.fieldKey === "cin" ? cin : c.fieldKey === "totalAssets" ? "900" : c.value,
        sourceReference: { inventoryId: c.inventoryId, location: c.sourceLocation, method: c.method, period: c.financialPeriod },
      })),
    });
    const root = `/api/v1/companies/${company.id}`;
    const approve = () =>
      request(app).post(root + "/employee-approve-all").set("Authorization", employee)
        .send({ financialYear, datasetConfirmed: true, warningsAcknowledged: true });
    const handoff = () => request(app).get(`${root}/approved-filing-snapshot?financialYear=${financialYear}`)
      .set("Authorization", employee);
    const assets = (fields: any[]) => fields.find((f) => (f.definition?.id ?? f.id) === 106);

    expect((await approve()).status).toBe(409);
    const saved = await request(app).patch(root + "/aoc-fields/totalAssets/correct")
      .set("Authorization", employee).send({ financialYear, value: "12500000" });
    expect(saved.status).toBe(200);

    const mapping = await request(app).get(`${root}/aoc-mapping?financialYear=${financialYear}`).set("Authorization", employee);
    expect(assets(mapping.body.fields)).toMatchObject({ status: "approved", selectedValue: "12500000" });
    expect(assets(mapping.body.fields).candidates[0].value).toBe("900");

    const partnerGet = (path: string) => request(app).get("/api/v1" + path).set("Authorization", partner);
    const queued = async () => (await partnerGet("/ca-review/queue")).body.queue.find((f: any) => f.filingId === filing.id);
    const forwarded = await approve();
    expect(forwarded.body.validation?.issues ?? []).toEqual([]);
    expect(forwarded.status).toBe(200);
    expect(await queued()).toMatchObject({ status: "awaiting_ca_approval", employeeEmail: "correction-ca_associate@example.test", approvals: [] });
    const own = await request(app).post(root + "/ca-final-approve-all").set("Authorization", employee)
      .send({ financialYear, datasetConfirmed: true });
    expect(own.status).toBe(403);
    expect((await handoff()).status).toBe(409);
    const final = await request(app).post(root + "/ca-final-approve-all").set("Authorization", partner)
      .send({ financialYear, datasetConfirmed: true });
    expect(final.body.error).toBeUndefined();
    expect(final.status).toBe(200);

    const approved = await handoff();
    expect(approved.status).toBe(200);
    expect(approved.headers["cache-control"]).toBe("no-store");
    expect(approved.body).toMatchObject({ filingId: filing.id, revision: final.body.approval.revision });
    expect(assets(approved.body.snapshot.fields).selectedValue).toBe("12500000");

    const edited = await request(app).patch(root + "/aoc-fields/totalAssets/correct")
      .set("Authorization", employee).send({ financialYear, value: "12500001" });
    expect(edited.status).toBe(200);
    expect((await handoff()).status).toBe(409);

    const checks = await prisma.filingCheck.findMany({
      where: { filingId: filing.id, trigger: { in: ["employee_approval", "ca_final_approval"] } },
    });
    expect(checks.map((c) => assets((c.snapshot as any).fields).selectedValue)).toEqual(["12500000", "12500000"]);

    // Approval records are not check results, so the checks panel must never receive one.
    expect((await partnerGet(`/filings/${filing.id}/checks`).expect(200)).body).toEqual({ current: null });

    const revision = final.body.approval.revision;
    const signed = { revision, approvedBy: "correction-ca_partner@example.test", invalidatedAt: null };
    expect((await queued()).approvals).toMatchObject([signed]);
    // A later edit must not erase the approval from history, or leave it looking current.
    await request(app).patch(root + "/aoc-fields/totalAssets/correct")
      .set("Authorization", employee).send({ financialYear, value: "12500001" }).expect(200);
    const changed = await queued();
    expect(changed).toMatchObject({ status: "in_review", approvals: [{ revision, invalidatedAt: expect.any(String) }] });
    const review = await partnerGet(`/companies/${company.id}/ca-review?financialYear=${financialYear}`);
    expect(assets(review.body.approvals.find((a: any) => a.revision === revision).snapshot.fields).selectedValue).toBe("12500000");
    expect((await partnerGet(`/companies/${company.id}/approved-filing-snapshot?financialYear=${financialYear}`)).status).toBe(409);
  },
);
