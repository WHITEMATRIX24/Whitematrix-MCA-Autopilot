// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { App } from "../src/popup/App.js";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

it("asks to sign in again when the hour-long sign-in ends before filling", async () => {
  const saved: Record<string, unknown> = { officeAccessToken: "old" };
  const tab = { id: 1, url: "http://localhost:4188/aoc4-mock.html" };
  vi.stubGlobal("chrome", {
    tabs: { query: async () => [tab] },
    storage: { session: { get: async () => ({ ...saved }), set: async () => {}, remove: async (key: string) => { delete saved[key]; } } },
  });
  vi.stubGlobal("fetch", async (url: string) => url.endsWith("/companies")
    ? Response.json({ companies: [{ id: "c-1", name: "Connected Co", cin: "U72900MH2020PTC000099" }] })
    : Response.json({ error: "Invalid or expired authentication token." }, { status: 401 }));
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
  await act(async () => root.render(<App />));
  await settle();
  const year = box.querySelector<HTMLInputElement>('input[placeholder="2025-26"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(year, "2025-26");
    year.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => [...box.querySelectorAll("button")].find((b) => b.textContent?.includes("Fill this part"))!.click());
  await settle();
  expect(box.textContent).toContain("Your session ended. Sign in again.");
  expect(box.querySelector('input[type="password"]')).not.toBeNull();
  expect(saved).toEqual({});
  act(() => root.unmount());
});
