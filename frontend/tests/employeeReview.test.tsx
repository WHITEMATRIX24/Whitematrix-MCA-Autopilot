// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { EmployeeReviewPage } from "../src/pages/EmployeeReviewPage.js";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

const company = {
  id: "c-1",
  name: "Synthetic Demo Pvt Ltd",
  cin: "U72900MH2020PTC000099",
  companyType: "Private Limited",
  archivedAt: null,
};

function mockEndpoints(approvalBlocked: boolean) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("/aoc-mapping")) {
      return new Response(
        JSON.stringify({
          formType: "AOC-4",
          formVersion: "v3-2025.07",
          financialYear: "2025-26",
          totalFields: 564,
          statusCounts: { extracted: 1, missing_information: 1 },
          conflictCount: 0,
          ocrAnomalyCount: 0,
          priorYearRejectedCount: 0,
          fields: [
            {
              definition: {
                id: 106,
                section: "04 · Balance sheet",
                label: "Total assets",
                formVersion: "v3-2025.07",
                populationMethod: "rule_based_calculation",
                dataType: "currency",
                expectedSources: ["Balance Sheet"],
                manualInputRequired: false,
              },
              status: "extracted",
              selectedValue: "12500000",
              candidates: [
                {
                  id: "cand-1",
                  fieldKey: "totalAssets",
                  value: "12500000",
                  sourceLocation: "BS!C3",
                  method: "statement-v1",
                  origin: "deterministic",
                  confidence: 0.95,
                },
              ],
              hasConflict: false,
              ocrNumericAnomaly: false,
              ocrReviewRequired: false,
              warnings: [],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.includes("/aoc-validation")) {
      return new Response(
        JSON.stringify({
          companyId: "c-1",
          companyCin: company.cin,
          financialYear: "2025-26",
          formVersion: "v3-2025.07",
          ruleVersion: "aoc4-validation-v1.0",
          approvalBlocked,
          severityCounts: {
            blocking_error: approvalBlocked ? 1 : 0,
            warning: 0,
            info: 0,
            missing_mandatory: 0,
            conditional_required: 0,
            conflict: 0,
          },
          issueCount: approvalBlocked ? 1 : 0,
          issues: approvalBlocked
            ? [
                {
                  ruleId: "FIN-BS-001",
                  ruleVersion: "aoc4-validation-v1.0",
                  formVersion: "v3-2025.07",
                  ruleStatus: "verified_mca",
                  category: "financial",
                  severity: "blocking_error",
                  affectedFieldKey: "totalAssets",
                  inventoryId: 106,
                  sourceEvidence: [],
                  extractedValue: "12500000",
                  expectedRelationship: "Total Assets = Equity + Liabilities",
                  actualValue: "12500000 vs 12000000",
                  difference: "500000",
                  reason: "Balance Sheet imbalance",
                  correctiveAction: "Reconcile totals.",
                },
              ]
            : [],
          checksSummary: {
            passedRuleIds: ["FIN-PL-002"],
            notExecutedRules: [
              { ruleId: "FIN-EPS-001", reason: "Weighted-average shares missing." },
            ],
          },
          aiNotice: "All checks deterministic.",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.includes("/employee-approval-status")) {
      return new Response(
        JSON.stringify({ filingId: "f-1", status: "in_review", latestEmployeeApproval: null }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.includes("/employee-approve-all")) {
      return new Response(
        JSON.stringify({
          status: "awaiting_ca_approval",
          approval: { id: "chk-1", revision: 2, createdAt: new Date().toISOString() },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response("{}", { status: 200 });
  });
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 10));
  });
}

describe("Phase 7 — EmployeeReviewPage", () => {
  it("blocks Approve All & Forward to CA when blocking validation errors exist and shows passed vs not-executed checks", async () => {
    mockEndpoints(true);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <EmployeeReviewPage
          token="tok"
          company={company}
          financialYear="2025-26"
          documents={[]}
        />,
      );
    });
    await flush();

    const text = container.textContent ?? "";
    expect(text).toContain("FIN-BS-001");
    expect(text).toContain("Checks Passed (1)");
    expect(text).toContain("Not Executed — Missing Inputs (1)");
    expect(text).toContain("04 · Balance sheet");

    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await act(async () => {
      checkbox.click();
    });
    const buttons = [...container.querySelectorAll("button")];
    const approveBtn = buttons.find((b) =>
      b.textContent?.includes("Approve All & Forward to CA"),
    ) as HTMLButtonElement;
    expect(approveBtn.disabled).toBe(true);
    act(() => root.unmount());
  });

  it("enables and submits Approve All & Forward to CA once validation passes and employee confirms", async () => {
    const fetchSpy = mockEndpoints(false);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <EmployeeReviewPage
          token="tok"
          company={company}
          financialYear="2025-26"
          documents={[]}
        />,
      );
    });
    await flush();

    const buttons = [...container.querySelectorAll("button")];
    const approveBtn = buttons.find((b) =>
      b.textContent?.includes("Approve All & Forward to CA"),
    ) as HTMLButtonElement;
    expect(approveBtn.disabled).toBe(true);

    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await act(async () => {
      checkbox.click();
    });
    expect(approveBtn.disabled).toBe(false);

    await act(async () => {
      approveBtn.click();
    });
    await flush();

    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/employee-approve-all"),
      expect.objectContaining({ method: "POST" }),
    );
    act(() => root.unmount());
  });
});
