import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { App } from "../src/App.js";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => { vi.stubEnv("MODE", "sample"); });
afterEach(() => { localStorage.clear(); sessionStorage.clear(); vi.unstubAllEnvs(); });

it("restores the employee session, switches theme, moves between pages and removes a document", async () => {
  sessionStorage.setItem("mca-session", JSON.stringify({ workspace: "employee", name: "asha" }));
  history.replaceState(null, "", "/employee/dashboard");
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const until = async (check: () => unknown) => {
    for (let i = 0; i < 150 && !check(); i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(check()).toBeTruthy();
  };
  const press = (label: string) => act(async () =>
    [...container.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent)?.includes(label))!.click());
  await act(async () => root.render(<App />));
  await until(() => container.textContent?.includes("fields verified"));

  const theme = container.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Light mode"]')!;
  expect(theme.getAttribute("aria-checked")).toBe("true");
  act(() => theme.click());
  expect(container.querySelector(".workspace")?.getAttribute("data-theme")).toBe("dark");

  await press("Review filing");
  await until(() => location.pathname === "/employee/review" && container.textContent?.includes("Needs attention"));
  expect(container.textContent).not.toContain("564-field coverage");
  expect(container.textContent).not.toContain("Approve entire AOC-4");
  await act(async () => { history.back(); await new Promise((r) => setTimeout(r, 50)); });
  await until(() => location.pathname === "/employee/dashboard" && container.textContent?.includes("fields verified"));

  await press("Upload documents");
  await until(() => container.querySelector(".remove-file"));
  const modal = container.querySelector("dialog.remove-dialog") as HTMLDialogElement;
  modal.showModal = () => { modal.open = true; };
  modal.close = () => { modal.open = false; modal.dispatchEvent(new Event("close")); };
  const count = container.querySelectorAll(".remove-file").length;
  act(() => container.querySelector<HTMLButtonElement>(".remove-file")!.click());
  expect(modal.open).toBe(true);
  act(() => modal.querySelector("button")!.click());
  expect(container.querySelectorAll(".remove-file")).toHaveLength(count);
  act(() => container.querySelector<HTMLButtonElement>(".remove-file")!.click());
  await act(async () => modal.querySelector<HTMLButtonElement>(".danger")!.click());
  await until(() => container.querySelectorAll(".remove-file").length === count - 1);
  act(() => root.unmount());
  container.remove();
}, 20000);
