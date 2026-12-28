import { describe, expect, it, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { CoverageDashboard } from "../src/pages/CoverageDashboard.js";

describe("CoverageDashboard", () => {
  it("prompts for financial year when missing", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(
        <CoverageDashboard token="tok" companyId="c-1" financialYear="" />,
      );
    });

    expect(container.textContent).toContain("Select a financial year");

    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("renders live 564-field coverage report fetched from backend", async () => {
    const mockReport = {
      company: { id: "c-1", name: "Test Co", cin: "U72900MH2020PTC000001" },
      financialYear: "2025-26",
      filing: null,
      documentCount: 0,
      hasCompletedExtraction: false,
      totalFields: 564,
      statusCounts: {
        awaiting_extraction: 400,
        extracted_unverified: 10,
        missing_information: 0,
        conflicting_values: 2,
        awaiting_calculation: 20,
        requires_manual_input: 130,
        not_applicable: 1,
        ca_verified: 1,
      },
      methodCounts: {
        document_extraction: 400,
        company_master: 20,
        rule_based_calculation: 20,
        conditional_field: 50,
        mca_portal_lookup: 10,
        manual_ca_input: 50,
        attachment_or_declaration: 14,
      },
      sections: [
        { section: "01 · Company and period", total: 12, verified: 1, extracted: 0, conflicts: 0, missing: 0 },
      ],
      fields: [
        {
          id: 1,
          section: "01 · Company and period",
          field: "1a CIN",
          expectedSource: "Company profile and MCA record",
          verification: "CA review required",
          applicability: "unresolved",
          missingPolicy: "leave unresolved",
          populationMethod: "company_master",
          status: "ca_verified",
          extractedValue: "U72900MH2020PTC000001",
          verifiedValue: "U72900MH2020PTC000001",
          candidateCount: 1,
          distinctValues: ["U72900MH2020PTC000001"],
          sourceReferences: [],
          reviewStatus: "approved",
          validationMessage: null,
        },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockReport,
      }),
    );

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <CoverageDashboard token="tok" companyId="c-1" financialYear="2025-26" />,
      );
    });

    expect(container.textContent).toContain("AOC-4 · 564-Field Coverage");
    expect(container.textContent).toContain("1a CIN");
    expect(container.textContent).toContain("CA verified");
    expect(container.textContent).toContain("Conflicting values");

    act(() => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });
});
