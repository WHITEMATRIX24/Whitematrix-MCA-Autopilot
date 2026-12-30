// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { CaWorkspace } from "../src/pages/CaWorkspace.js";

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

describe("CA workspace with a server session", () => {
  it("shows a submitted filing from the server and sends the approval for its exact revision", async () => {
    const request = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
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
      if (url.includes("/documents")) return Response.json({ documents: [] });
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
      root.render(<CaWorkspace session={{ workspace: "ca", name: "partner", accessToken: "tok" }} path="/ca/approvals/f-1"
        go={vi.fn()} light toggleLight={vi.fn()} onSignOut={vi.fn()} />);
    });
    await flush();
    await flush();

    const text = container.textContent ?? "";
    expect(text).toContain("Synthetic Co Pvt Ltd");
    expect(text).toContain("abcdef1234567890");
    expect(text).toContain("12500000");
    expect(text).toContain("Return for correction");
    await act(async () => container.querySelector<HTMLInputElement>('input[name="confirm"]')!.click());
    await act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === "Approve filing")!.click());
    const sent = request.mock.calls.find(([url]) => String(url).includes("/companies/c-1/ca-final-approve-all"));
    expect(JSON.parse(String(sent?.[1]?.body))).toMatchObject({ financialYear: "2025-26", expectedRevision: 2, datasetConfirmed: true });
    await flush();
    act(() => root.unmount());
  });
});
