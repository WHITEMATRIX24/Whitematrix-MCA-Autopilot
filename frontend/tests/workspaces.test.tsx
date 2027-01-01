import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { App } from "../src/App.js";
import { resolveRoute } from "../src/routes.js";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const employee = { workspace: "employee", name: "asha", accessToken: "t" } as const;
const ca = { workspace: "ca", name: "ravi", accessToken: "t" } as const;

let root: Root;
let box: HTMLDivElement;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.stubEnv("MODE", "sample");
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(Error("The sample workspace must not call a server"))));
  box = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  act(() => root?.unmount());
  box.remove();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function until(check: () => unknown, label: string) {
  for (let i = 0; i < 150; i += 1) {
    if (check()) return;
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  }
  throw Error(`Timed out: ${label}\n${location.pathname}\n${box.textContent?.slice(0, 1500)}`);
}
const shows = (text: string) => until(() => box.textContent?.includes(text), text);
const button = (text: string) =>
  [...box.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent)?.includes(text));
async function press(text: string) {
  await until(() => button(text) && !button(text)!.disabled, `button ${text}`);
  await act(async () => button(text)!.click());
}
async function type(selector: string, value: string) {
  await until(() => box.querySelector(selector), selector);
  const input = box.querySelector(selector) as HTMLInputElement;
  const proto = input.tagName === "TEXTAREA" ? HTMLTextAreaElement : HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function open(path: string) {
  history.replaceState(null, "", path);
  root = createRoot(box);
  await act(async () => root.render(<App />));
}
async function signIn(role: "Employee" | "CA") {
  await until(() => box.querySelector('[name="password"]'), "login form");
  await act(async () =>
    [...box.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((b) => b.textContent === role)!.click());
  await type('[name="username"]', "tester");
  await type('[name="password"]', "not-a-real-password");
  await act(async () => box.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
}

it("sends each visitor to a page their role may open", () => {
  expect(resolveRoute("/", null)).toBe("/employee/login");
  expect(resolveRoute("/ca/history", null)).toBe("/ca/login");
  expect(resolveRoute("/employee/documents", null)).toBe("/employee/login");
  expect(resolveRoute("/employee/login", employee)).toBe("/employee/dashboard");
  expect(resolveRoute("/employee/documents/", employee)).toBe("/employee/documents");
  expect(resolveRoute("/ca/approvals", employee)).toBe("/employee/dashboard");
  expect(resolveRoute("/employee/documents", ca)).toBe("/ca/approvals");
  expect(resolveRoute("/ca/approvals/filing-1", ca)).toBe("/ca/approvals/filing-1");
  expect(resolveRoute("/ca/nonsense", ca)).toBe("/ca/approvals");
  expect(resolveRoute("/employee/toString", employee)).toBe("/employee/dashboard");
});

it("opens the employee workspace from the shared login, without CA screens or stored passwords", async () => {
  await open("/employee/login");
  await signIn("Employee");
  await until(() => location.pathname === "/employee/dashboard", "employee landing");
  await shows("Placeholder Tech Solutions");
  expect(button("Approval history")).toBeUndefined();
  expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain("not-a-real-password");
  await press("Sign out");
  await until(() => location.pathname === "/employee/login", "back to login");
}, 15000);

it("keeps the URL in step with the chosen role", async () => {
  await open("/ca/login");
  await until(() => box.querySelector('[role="radio"][aria-checked="true"]')?.textContent === "CA", "CA selected");
  await act(async () => box.querySelector<HTMLButtonElement>('[role="radio"]')!.click());
  expect(location.pathname).toBe("/employee/login");
});

it("lets a CA approve a ready filing but not a blocked one, and records it in history", async () => {
  await open("/ca/login");
  await signIn("CA");
  await until(() => location.pathname === "/ca/approvals", "CA landing");
  await shows("Sample Manufacturing Works");
  expect(button("Upload documents")).toBeUndefined();

  await press("Review Example Agro Foods");
  await shows("Approval is blocked");
  await act(async () => box.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click());
  expect(button("Approve filing")?.disabled).toBe(true);

  await press("Back to approvals");
  await press("Review Sample Manufacturing Works");
  await until(() => box.querySelector('input[name="confirm"]') && box.textContent?.includes("Sample Manufacturing"), "review");
  await act(async () => box.querySelector<HTMLInputElement>('input[name="confirm"]')!.click());
  await press("Approve filing");
  await shows("Filing approved");
  await press("Approval history");
  await until(() => location.pathname === "/ca/history", "history");
  await shows("Sample Manufacturing Works");
  await shows("tester");
}, 20000);

it("walks through password recovery without calling a server or signing anyone in", async () => {
  await open("/ca/login");
  const submit = () => act(async () => box.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
  await press("Forgot Password?");
  await type('[name="email"]', "ravi@example.test");
  await submit();
  await shows("OTP sent to ravi@example.test");
  expect(box.textContent).toContain("no emails are sent");
  await type('[name="otp"]', "1234");
  await submit();
  await shows("Enter the 6-digit OTP.");
  await type('[name="otp"]', "123456");
  await submit();
  await shows("OTP verified for ravi@example.test (preview)");
  expect(sessionStorage.getItem("mca-session")).toBeNull();
  await press("Back to Login");
  await until(() => box.querySelector('[name="password"]'), "login form");
  expect(location.pathname).toBe("/ca/login");
  expect(box.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe("CA");
  expect(fetch).not.toHaveBeenCalled();
});

it("resizes the login card around fields that stay in place", async () => {
  await open("/employee/login");
  await type('[name="username"]', "asha");
  const username = box.querySelector('[name="username"]');
  const footer = (text: string) =>
    [...box.querySelectorAll<HTMLButtonElement>(".wm-card-footer button")].find((b) => b.textContent === text && !b.closest("[inert]"))!;
  await act(async () => footer("Create Account").click());
  await until(() => box.querySelector('[name="fullName"]') && !footer("Create Account"), "sign-up form");
  expect(box.querySelector('[name="username"]')).toBe(username);
  expect((username as HTMLInputElement).value).toBe("asha");
  await act(async () => footer("Login").click());
  // The leaving field stays while it closes, but can no longer be reached.
  expect(box.querySelector('[name="fullName"]')?.closest("[inert]")).toBeTruthy();
  await until(() => !box.querySelector('[name="fullName"]'), "field removed");
  expect(box.querySelector('[name="username"]')).toBe(username);
});

it("marks the field that needs fixing until it is edited", async () => {
  await open("/employee/login");
  const invalid = () => [...box.querySelectorAll('[aria-invalid="true"]')].map((e) => e.getAttribute("name"));
  await act(async () => box.querySelector<HTMLButtonElement>(".wm-ribbon-btn")!.click());
  expect(invalid()).toEqual(["username"]);
  await type('[name="username"]', "asha");
  expect(invalid()).toEqual([]);
  await until(() => !box.querySelector(".wm-status-msg"), "message cleared");
});
