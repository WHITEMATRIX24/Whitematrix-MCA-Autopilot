import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { signJwt } from "../src/middleware/auth.js";
import {
  buildImmutableSnapshot,
  computeDatasetHash,
  hasUnacknowledgedWarnings,
  isDistinctApprover,
} from "../src/services/approvalWorkflow.js";
import { buildFieldMappingSnapshot } from "../src/services/aocMappingEngine.js";
import { runValidationEngine } from "../src/services/validationEngine.js";

describe("Phase 7 & 8 — Immutable Snapshots, Distinct Approver, and RBAC", () => {
  it("computes deterministic SHA-256 datasetHash and detects tampering", () => {
    const base = {
      companyId: "c-1",
      financialYear: "2025-26",
      formVersion: "v3-2025.07",
      documents: [{ id: "d-1", sha256Checksum: "abc123" }],
      masterVersions: [{ id: "m-1", version: 1 }],
      fields: [{ id: 106, selectedValue: "12500000", status: "extracted" }],
      corrections: [{ fieldKey: "totalAssets", verifiedValue: "12500000" }],
    };
    const h1 = computeDatasetHash(base);
    const h2 = computeDatasetHash({ ...base });
    const tamperedField = computeDatasetHash({
      ...base,
      fields: [{ id: 106, selectedValue: "12500001", status: "extracted" }],
    });
    const tamperedDoc = computeDatasetHash({
      ...base,
      documents: [{ id: "d-1", sha256Checksum: "changed" }],
    });
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
    expect(tamperedField).not.toBe(h1);
    expect(tamperedDoc).not.toBe(h1);
  });

  it("builds a complete 564-field immutable snapshot and enforces distinct approvers & warning acknowledgement", () => {
    const mapping = buildFieldMappingSnapshot({
      financialYear: "2025-26",
      hasCompletedExtraction: true,
      candidates: [],
    });
    const validation = runValidationEngine({
      companyId: "c-1",
      companyCin: "U72900MH2020PTC000099",
      financialYear: "2025-26",
      candidates: [],
    });
    const snap = buildImmutableSnapshot({
      company: { id: "c-1", name: "Synth Co", cin: "U72900MH2020PTC000099" },
      financialYear: "2025-26",
      revision: 3,
      actor: { sub: "emp-1", email: "emp@example.test" },
      warningsAcknowledged: true,
      mapping,
      validation,
      documents: [{ id: "d-1", filename: "bs.xlsx", sha256Checksum: "deadbeef", processingStatus: "awaiting_review", scanStatus: "clean" }],
      masterVersions: [],
      corrections: [],
    });
    expect(snap.fields).toHaveLength(564);
    expect(snap.datasetHash).toHaveLength(64);
    expect(snap.warningsAcknowledged).toBe(true);
    expect(isDistinctApprover("emp-1", "emp-1")).toBe(false);
    expect(isDistinctApprover("emp-1", "ca-1")).toBe(true);
    expect(isDistinctApprover(null, "ca-1")).toBe(false);
    expect(hasUnacknowledgedWarnings({ ...validation, severityCounts: { ...validation.severityCounts, warning: 1 } })).toBe(true);
    expect(hasUnacknowledgedWarnings({ ...validation, severityCounts: { ...validation.severityCounts, warning: 0 } })).toBe(false);
  });

  it("blocks unauthenticated and employee roles from CA queue, final approval, and return endpoints", async () => {
    const app = createApp();
    const empToken = signJwt({ sub: "emp-1", email: "emp@example.test", role: "ca_associate" });

    expect((await request(app).get("/api/v1/ca-review/queue")).status).toBe(401);
    expect(
      (await request(app).get("/api/v1/ca-review/queue").set("Authorization", `Bearer ${empToken}`)).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post("/api/v1/companies/00000000-0000-0000-0000-000000000001/ca-final-approve-all")
          .set("Authorization", `Bearer ${empToken}`)
          .send({ financialYear: "2025-26", datasetConfirmed: true })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post("/api/v1/companies/00000000-0000-0000-0000-000000000001/ca-return-for-correction")
          .set("Authorization", `Bearer ${empToken}`)
          .send({ financialYear: "2025-26", remarks: "Fix totals" })
      ).status,
    ).toBe(403);
    expect(
      (await request(app).get("/api/v1/companies/00000000-0000-0000-0000-000000000001/approved-filing-snapshot?financialYear=2025-26")).status,
    ).toBe(401);
  });
});
