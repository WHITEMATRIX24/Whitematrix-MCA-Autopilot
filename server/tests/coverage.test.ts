import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { signJwt } from "../src/middleware/auth.js";
import {
  buildAocCoverageReport,
  loadAocInventory,
  loadAocSourceRegistry,
} from "../src/services/aocCoverage.js";

describe("AOC-4 564-Field Coverage Service & API", () => {
  const company = {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Synthetic Test Co",
    cin: "U72900MH2020PTC000001",
  };

  it("loads all 564 inventory and source registry entries in order", () => {
    const inv = loadAocInventory();
    const reg = loadAocSourceRegistry();
    expect(inv).toHaveLength(564);
    expect(reg).toHaveLength(564);
    expect(inv.map((r) => r.id)).toEqual(reg.map((r) => r.id));
    expect(inv[0].id).toBe(1);
    expect(inv[563].id).toBe(564);
  });

  it("computes statuses deterministically without mixing financial years", () => {
    const report = buildAocCoverageReport({
      company,
      financialYear: "2025-26",
      filing: {
        id: "f-1",
        formType: "AOC-4",
        formVersion: "2026.1",
        financialYear: "2025-26",
        status: "in_review",
      },
      documentCount: 1,
      hasCompletedExtraction: true,
      candidates: [
        {
          id: "c-1",
          fieldKey: "inventory4",
          documentId: "d-1",
          documentName: "bs.xlsx",
          extractedValue: "Alpha Ltd",
          sourcePage: 1,
          sourceReference: { inventoryId: 4, location: "BS!A1" },
          candidateStatus: "pending",
        },
        {
          id: "c-2",
          fieldKey: "inventory4",
          documentId: "d-2",
          documentName: "br.docx",
          extractedValue: "Alpha Private Limited",
          sourcePage: 1,
          sourceReference: { inventoryId: 4, location: "Paragraph 2" },
          candidateStatus: "pending",
        },
        {
          id: "c-3",
          fieldKey: "inventory78",
          documentId: "d-1",
          documentName: "bs.xlsx",
          extractedValue: "100000",
          sourcePage: 1,
          sourceReference: { inventoryId: 78, location: "BS!C4" },
          candidateStatus: "pending",
        },
      ],
      filingFields: [
        {
          fieldKey: "cin",
          verifiedValue: "U72900MH2020PTC000001",
          reviewStatus: "approved",
          validationStatus: "valid",
          validationMessage: null,
        },
        {
          fieldKey: "inventory12",
          verifiedValue: "Not applicable",
          reviewStatus: "approved",
          validationStatus: "valid",
          validationMessage: null,
        },
      ],
      companyFacts: [
        // Wrong financial year fact must be ignored
        {
          factKey: "shareCapital",
          factValue: { value: "999999" },
          sourceDocumentId: "d-old",
          sourceDocumentName: "old.xlsx",
          sourcePage: 1,
          financialYear: "2024-25",
        },
      ],
    });

    expect(report.totalFields).toBe(564);
    const totalByStatus = Object.values(report.statusCounts).reduce((a, b) => a + b, 0);
    expect(totalByStatus).toBe(564);

    const byId = new Map(report.fields.map((r) => [r.id, r]));
    expect(byId.get(1)?.status).toBe("ca_verified");
    expect(byId.get(4)?.status).toBe("conflicting_values");
    expect(byId.get(4)?.extractedValue).toBeNull();
    expect(byId.get(12)?.status).toBe("not_applicable");
    // Must stay extracted_unverified (NOT ca_verified from 2024-25 fact!)
    expect(byId.get(78)?.status).toBe("extracted_unverified");
  });

  it("enforces authentication and valid financialYear on GET /aoc-coverage", async () => {
    const app = createApp();
    const unauth = await request(app).get(
      `/api/v1/companies/${company.id}/aoc-coverage?financialYear=2025-26`,
    );
    expect(unauth.status).toBe(401);

    const token = signJwt({
      sub: "00000000-0000-4000-8000-000000000001",
      email: "ca.partner@placeholder.example",
      role: "ca_partner",
    });

    const unauthorizedCompany = await request(app)
      .get(`/api/v1/companies/${company.id}/aoc-coverage?financialYear=2025-26`)
      .set("Authorization", `Bearer ${token}`);
    // Without a database the server cannot check access, so it must refuse rather than let the request through.
    const [status, error] = process.env.MCA_TEMP_DB === "yes" ? [404, "Resource unavailable."] : [503, "The server can't reach its database. Try again shortly."];
    expect(unauthorizedCompany.status).toBe(status);
    expect(unauthorizedCompany.body).toEqual({ error });
  });
});
