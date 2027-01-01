import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Checks } from "../src/pages/Checks.js";
import type { ExtractionFieldItem } from "../src/types/workspace.js";

it("lists the open issues, says when none are left, and shows nothing before the first check", async () => {
  const container = document.createElement("div"), root = createRoot(container);
  const check = { revision: 5, automated: ["Check assets"], pending: ["companyName"],
    snapshot: { year: "2025-26", values: { companyName: "Example" }, reused: { companyName: "version" } } };
  let current: typeof check | null = check;
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ current })));
  const render = () => act(async () =>
    root.render(<Checks token="mock" fields={[{ filingId: "test", fieldKey: "companyName", fieldLabel: "Company name" }] as ExtractionFieldItem[]} />));
  try {
    await render();
    expect(container.textContent).toContain("Check assets");
    expect(container.textContent).toContain("From the verified company profile");
    current = { ...check, automated: [] };
    await render();
    expect(container.textContent).toContain("No issues found");
    current = null;
    await render();
    expect(container.textContent).toBe("");
    expect(container.querySelector("button")).toBeNull();
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
