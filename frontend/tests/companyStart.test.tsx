import { describe, expect, it, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { CompanyStartPage } from "../src/pages/CompanyStartPage.js";

describe("Phase 1 — CompanyStartPage", () => {
  it("loads verified effective-dated master data, excludes expired directors, and continues to Upload", async () => {
    const onContinue = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          id: "c-1",
          name: "Synthetic Alpha Pvt Ltd",
          cin: "U72900MH2020PTC000001",
          companyType: "Private Limited",
          years: [{ label: "2025-26" }],
          master: [
            {
              id: "m-1",
              kind: "director",
              recordKey: "director:00000001:2020-04-01",
              version: 1,
              status: "verified",
              effectiveFrom: "2020-04-01",
              effectiveTo: "2024-03-31",
              data: { directorName: "Expired Director", din: "00000001" },
            },
            {
              id: "m-2",
              kind: "director",
              recordKey: "director:00000002:2024-04-01",
              version: 1,
              status: "verified",
              effectiveFrom: "2024-04-01",
              effectiveTo: null,
              data: { directorName: "Active Director", din: "00000002" },
            },
          ],
        }),
      }),
    );

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <CompanyStartPage
          companies={[
            {
              id: "c-1",
              name: "Synthetic Alpha Pvt Ltd",
              cin: "U72900MH2020PTC000001",
              companyType: "Private Limited",
              archivedAt: null,
            },
          ]}
          selectedCompanyId="c-1"
          financialYear="2025-26"
          token="tok"
          onContinue={onContinue}
        />,
      );
    });

    expect(container.textContent).toContain("Active Director (DIN 00000002)");
    expect(container.textContent).not.toContain("Expired Director");

    const form = container.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(onContinue).toHaveBeenCalledWith("c-1", "2025-26");

    act(() => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });

  it("validates CIN and financial year before creating a new company", async () => {
    const onContinue = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(
        <CompanyStartPage
          companies={[]}
          selectedCompanyId=""
          financialYear="2025-26"
          token="tok"
          onContinue={onContinue}
        />,
      );
    });

    const inputs = container.querySelectorAll("input");
    const nameInput = inputs[0] as HTMLInputElement;
    const cinInput = inputs[1] as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        nameInput,
        "Beta Test Pvt Ltd",
      );
      nameInput.dispatchEvent(new Event("input", { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        cinInput,
        "INVALID_CIN",
      );
      cinInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(container.textContent).toContain("valid 21-character MCA CIN");
    expect(onContinue).not.toHaveBeenCalled();

    act(() => {
      root.unmount();
    });
    container.remove();
  });
});
