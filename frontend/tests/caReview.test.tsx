// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { CaReviewPage } from "../src/pages/CaReviewPage.js";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 15));
  });
}

describe("Phase 8 — CaReviewPage", () => {
  it("blocks non-CA employee roles from accessing the CA approval workspace", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<CaReviewPage token="tok" userRole="ca_associate" />);
    });
    expect(container.textContent).toContain("Restricted access");
    act(() => root.unmount());
  });

  it("renders CA review queue, immutable dataset hash, Final Approve All, and Return for Correction controls", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/ca-review/queue")) {
        return new Response(
          JSON.stringify({
            queue: [
              {
                filingId: "f-1",
                companyId: "c-1",
                companyName: "Synthetic Co Pvt Ltd",
                companyCin: "U72900MH2020PTC000099",
                financialYear: "2025-26",
                status: "awaiting_ca_approval",
                datasetRevision: 2,
                datasetHash: "abcdef1234567890abcdef1234567890",
                employeeEmail: "emp@example.test",
                employeeApprovedAt: "2026-12-28T10:00:00Z",
                caApprovedAt: null,
                lastReturnRemarks: null,
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          filingId: "f-1",
          status: "awaiting_ca_approval",
          latestRevision: 2,
          employeeApproval: {
            id: "chk-1",
            revision: 2,
            snapshot: {
              companyName: "Synthetic Co Pvt Ltd",
              companyCin: "U72900MH2020PTC000099",
              financialYear: "2025-26",
              datasetHash: "abcdef1234567890abcdef1234567890",
              actorEmail: "emp@example.test",
              approvedAt: "2026-12-28T10:00:00Z",
              fields: [
                {
                  id: 106,
                  section: "04 · Balance sheet",
                  label: "Total assets",
                  status: "extracted",
                  selectedValue: "12500000",
                  warnings: [],
                  candidates: [{ sourceLocation: "BS!C3", value: "12500000", method: "statement-v1" }],
                },
              ],
              corrections: [],
            },
          },
          caApproval: null,
          latestReturn: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<CaReviewPage token="tok" userRole="ca_partner" />);
    });
    await flush();
    await flush();

    const text = container.textContent ?? "";
    expect(text).toContain("Synthetic Co Pvt Ltd");
    expect(text).toContain("abcdef1234567890");
    expect(text).toContain("Final Approve All");
    expect(text).toContain("Return for Correction");
    act(() => root.unmount());
  });
});
