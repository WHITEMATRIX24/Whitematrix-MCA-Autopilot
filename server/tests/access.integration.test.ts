import { randomUUID } from "node:crypto";
import request from "supertest";
import { expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import { signJwt } from "../src/middleware/auth.js";
import { financialYearRow } from "../src/services/financialYear.js";
import { hashPassword } from "../src/services/passwordService.js";
import { VALID_CIN, baseValidCandidates } from "./aocFixture.js";

const db = it.skipIf(process.env.MCA_TEMP_DB !== "yes");
const financialYear = "2025-26";
type Role = "admin" | "ca_partner" | "ca_associate";

async function person(role: Role, companyId?: string, fullName: string = role) {
  const email = randomUUID() + "@example.test";
  const user = await prisma.user.create({ data: { email, role, fullName, hashedPassword: "unused" } });
  if (companyId) await prisma.companyAccess.create({ data: { companyId, userId: user.id } });
  return { id: user.id, email, auth: "Bearer " + signJwt({ sub: user.id, email, role }) };
}
const newCompany = (digits: string) =>
  prisma.company.create({ data: { name: "Access Sample", cin: VALID_CIN.replace("000099", digits) } });
async function newFiling(company: { id: string; cin: string }) {
  const filing = await prisma.filing.create({
    data: { companyId: company.id, formType: "AOC-4", formVersion: "v3-2025.07", financialYear, status: "in_review" },
  });
  await prisma.extractionCandidate.createMany({
    data: baseValidCandidates().map((c) => ({
      companyId: company.id, filingId: filing.id, fieldKey: c.fieldKey, extractedValue: c.fieldKey === "cin" ? company.cin : c.value,
      sourceReference: { inventoryId: c.inventoryId, location: c.sourceLocation, method: c.method, period: c.financialPeriod },
    })),
  });
  return filing;
}

db("shows a CA only the filings of companies shared with them, and what blocks approval", async () => {
  const app = createApp();
  const company = await newCompany("000081");
  const filing = await newFiling(company);
  const employee = await person("ca_associate", company.id);
  const partner = await person("ca_partner", company.id);
  const outsider = await person("ca_partner");
  const admin = await person("admin");
  const root = `/api/v1/companies/${company.id}`;
  const queue = async (auth: string) =>
    (await request(app).get("/api/v1/ca-review/queue").set("Authorization", auth).expect(200)).body.queue.find((f: any) => f.filingId === filing.id);
  const giveBack = () => request(app).post(root + "/ca-return-for-correction").set("Authorization", partner.auth).send({ financialYear, remarks: "Check the totals" });

  // Nothing has been submitted, so there is nothing to return.
  await giveBack().expect(409);
  const submit = () => request(app).post(root + "/employee-approve-all").set("Authorization", employee.auth)
    .send({ financialYear, datasetConfirmed: true, warningsAcknowledged: true });
  await submit().expect(200);

  expect(await queue(outsider.auth)).toBeUndefined();
  expect(await queue(partner.auth)).toMatchObject({ status: "awaiting_ca_approval", blockers: [] });
  expect(await queue(admin.auth)).toMatchObject({ status: "awaiting_ca_approval" });

  // A change that slips past the normal routes must be visible before the CA presses Approve.
  await prisma.financialYear.createMany({ skipDuplicates: true, data: financialYearRow(company.id, financialYear) });
  const document = await prisma.document.create({
    data: {
      companyId: company.id, yearLabel: financialYear, filename: "late.csv", mimeType: "text/csv", fileType: "csv",
      storageKey: randomUUID(), sha256Checksum: "a".repeat(64), fileSizeBytes: 1n,
    },
  });
  const changed = ["The filing changed after it was submitted. Return it so the employee can submit it again."];
  expect((await queue(partner.auth)).blockers).toEqual(changed);
  const detail = await request(app).get(`${root}/ca-review?financialYear=${financialYear}`).set("Authorization", partner.auth).expect(200);
  expect(detail.body.blockers).toEqual(changed);
  const approve = () => request(app).post(root + "/ca-final-approve-all").set("Authorization", partner.auth).send({ financialYear, datasetConfirmed: true });
  expect((await approve()).status).toBe(409);

  await prisma.document.update({ where: { id: document.id }, data: { archivedAt: new Date() } });
  await approve().expect(200);
  // An approved filing is reopened by editing it, never by a second submission.
  await submit().expect(409);
});

db("tells the employee when nobody can approve their filing", async () => {
  const app = createApp();
  const company = await newCompany("000082");
  await newFiling(company);
  const partner = await person("ca_partner", company.id);
  const hidden = await prisma.user.findMany({ where: { role: "admin", isActive: true }, select: { id: true } });
  await prisma.user.updateMany({ where: { id: { in: hidden.map((u) => u.id) } }, data: { isActive: false } });
  try {
    const canApprove = async () => (await request(app)
      .get(`/api/v1/companies/${company.id}/employee-approval-status?financialYear=${financialYear}`).set("Authorization", partner.auth).expect(200)).body.hasApprover;
    expect(await canApprove()).toBe(false); // Only the person asking, who cannot approve their own work.
    await person("ca_associate", company.id);
    expect(await canApprove()).toBe(false);
    await person("ca_partner", company.id);
    expect(await canApprove()).toBe(true);
  } finally {
    await prisma.user.updateMany({ where: { id: { in: hidden.map((u) => u.id) } }, data: { isActive: true } });
  }
});

db("survives a mistyped address and keeps removed companies closed to everyone", async () => {
  const app = createApp();
  const admin = await person("admin");
  const get = (path: string) => request(app).get("/api/v1" + path).set("Authorization", admin.auth);
  for (const path of ["/jobs/not-an-id", "/jobs/" + randomUUID(), "/companies/not-an-id/facts", `/companies/${randomUUID()}/documents`, "/filings/nope/checks"])
    expect([path, (await get(path)).status]).toEqual([path, 404]);

  const cin = VALID_CIN.replace("000099", "000083");
  const partner = await person("ca_partner");
  const stranger = await person("ca_partner");
  const add = (auth: string) => request(app).post("/api/v1/companies").set("Authorization", auth).send({ name: "Removed Sample", cin });
  const { id } = (await add(partner.auth).expect(201)).body.company;
  await request(app).post(`/api/v1/companies/${id}/archive`).set("Authorization", partner.auth).expect(200);
  await get(`/companies/${id}/facts`).expect(404);
  // Adding it again brings back the same company, but only for someone who already had it.
  await add(stranger.auth).expect(409);
  expect((await add(partner.auth).expect(201)).body.company).toMatchObject({ id, archivedAt: null });
  await add(partner.auth).expect(409);
  await get(`/companies/${id}/facts`).expect(200);
  expect(await prisma.auditLog.count({ where: { resourceId: id, action: "company.restored" } })).toBe(1);
});

db("keeps file names, says who uploaded, and refuses a second reading of the same file", async () => {
  const app = createApp();
  const company = await newCompany("000084");
  const employee = await person("ca_associate", company.id, "Asha Employee");
  const root = `/api/v1/companies/${company.id}/documents`;
  const sent = await request(app).post(root).set("Authorization", employee.auth).field("financialYear", financialYear)
    .attach("file", Buffer.from(`CIN,Turnover\n${company.cin},1000`), "तुलन पत्र – 2026.csv").expect(202);
  expect(sent.body.document.processingStatus).toBe("queued");
  const read = () => request(app).get(root).set("Authorization", employee.auth);
  await expect.poll(async () => (await read()).body.documents[0].processingStatus, { timeout: 15000 }).toBe("awaiting_review");
  expect((await read()).body.documents[0]).toMatchObject({ filename: "तुलन पत्र – 2026.csv", uploadedBy: { fullName: "Asha Employee" } });

  const again = `${root}/${sent.body.document.id}/extract`;
  await prisma.processingJob.update({ where: { id: sent.body.jobId }, data: { status: "running" } });
  const busy = await request(app).post(again).set("Authorization", employee.auth).expect(409);
  expect(busy.body.error).toBe("This document is already being read.");
  await prisma.processingJob.update({ where: { id: sent.body.jobId }, data: { status: "completed" } });
}, 20000);

db("records a correction for a new year without breaking later profile checks", async () => {
  const app = createApp();
  const company = await newCompany("000085");
  const employee = await person("ca_associate", company.id);
  const correct = (key: string, value: string) => request(app).patch(`/api/v1/companies/${company.id}/aoc-fields/${key}/correct`)
    .set("Authorization", employee.auth).send({ financialYear: "2023-24", value });
  await correct("totalAssets", "5").expect(200);
  expect(await prisma.financialYear.count({ where: { companyId: company.id, label: "2023-24" } })).toBe(1);
  await correct("inventory565", "5").expect(400);
  await correct("totalAssets", "9".repeat(5001)).expect(400);
});

db("explains why access could not be given", async () => {
  const app = createApp();
  const company = await newCompany("000086");
  const partner = await person("ca_partner", company.id);
  const staff = await person("ca_associate");
  const grant = (email: string) => request(app).post(`/api/v1/companies/${company.id}/master`).set("Authorization", partner.auth).send({ action: "grant", email });
  expect((await grant("nobody@example.test").expect(409)).body.error).toBe("No active account uses that email. Create the account first.");
  await grant(staff.email).expect(200);
  expect((await grant(staff.email).expect(409)).body.error).toBe("That person already has access.");
});

db("counts only failed sign-ins towards the lock", async () => {
  const app = createApp();
  const email = randomUUID() + "@example.test", password = randomUUID();
  await prisma.user.create({ data: { email, role: "ca_associate", fullName: "Busy", hashedPassword: await hashPassword(password) } });
  const login = (secret: string) => request(app).post("/api/v1/auth/login").send({ email, password: secret });
  for (let i = 0; i < 10; i += 1) await login(password).expect(200);
  for (let i = 0; i < 8; i += 1) await login("wrong").expect(401);
  await login("wrong").expect(429);
}, 20000);
