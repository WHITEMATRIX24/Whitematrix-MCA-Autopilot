import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Checks } from "../src/pages/Checks.js";
import type { ExtractionFieldItem } from "../src/types/workspace.js";

it("gates approval on checks, partner role and exact revision, then shows history", async () => {
  const container = document.createElement("div"),
    root = createRoot(container);
  const fields = [{ filingId: "test" }] as ExtractionFieldItem[];
  const snapshot = {
    year: "2025-26",
    values: { companyName: "Example" },
    reused: { companyName: "version" },
  };
  const revision = {
    trigger: "extraction",
    revision: 5,
    snapshot,
    pending: [] as string[],
    automated: ["Check assets"],
  };
  const request = vi.fn(async (_url: string, init: RequestInit) =>
    Response.json(
      init.method === "POST"
        ? {
            ...revision,
            trigger: "approval",
            revision: 6,
            createdAt: "2026-06-01",
          }
        : { current: revision, approvals: [] },
    ),
  );
  vi.stubGlobal("fetch", request);
  vi.stubGlobal("confirm", () => true);
  const render = (partner: boolean) =>
    act(async () =>
      root.render(
        <Checks token="mock" fields={[...fields]} partner={partner} />,
      ),
    );
  try {
    await render(true);
    expect(container.querySelector("button")?.disabled).toBe(true);
    revision.automated = [];
    revision.pending = ["totalAssets"];
    await render(true);
    expect(container.querySelector("button")?.disabled).toBe(true);
    revision.pending = [];
    await render(false);
    expect(container.querySelector("button")).toBeNull();
    await render(true);
    await act(async () => container.querySelector("button")!.click());
    expect(JSON.parse(String(request.mock.calls.at(-1)?.[1].body))).toEqual({
      revision: 5,
      confirm: true,
    });
    expect(container.textContent).toContain("CA approved");
    expect(container.querySelector("a")?.download).toContain("r6.json");
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
