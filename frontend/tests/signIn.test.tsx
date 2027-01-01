import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/App.js";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const PASSWORD = "correct-horse-battery";
let root: Root, box: HTMLDivElement, role: string, expired: boolean, pending: object[];
const server = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const path = String(input).replace("http://localhost:4000/api/v1", "");
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  if (path === "/auth/login") return body.password === PASSWORD
    ? Response.json({ accessToken: "real-token", role }) : Response.json({ error: "Invalid email or password." }, { status: 401 });
  if (path === "/auth/register") return Response.json({ message: "Request sent for review." }, { status: 202 });
  if (path === "/health") return Response.json({ status: "ok" });
  if (expired || new Headers(init?.headers).get("Authorization") !== "Bearer real-token") return Response.json({ error: "Invalid or expired authentication token." }, { status: 401 });
  if (path === "/auth/pending-users") return role === "admin" ? Response.json({ users: pending }) : Response.json({ error: "Administrator access required." }, { status: 403 });
  if (path === "/auth/pending-users/u-1/approve") {
    if (body.verifiedFirmMember !== true) return Response.json({ error: "Confirm identity and firm membership first." }, { status: 400 });
    pending = [];
    return Response.json({ approved: true });
  }
  return Response.json(path === "/ca-review/queue" ? { queue: [] } : { companies: [] });
});

async function open(path: string) {
  history.replaceState(null, "", path);
  root = createRoot(box);
  await act(async () => root.render(<App />));
}
beforeEach(() => {
  sessionStorage.clear();
  server.mockClear();
  role = "ca_associate";
  expired = false;
  pending = [{ id: "u-1", email: "new@example.test", fullName: "New Person" }];
  vi.stubGlobal("fetch", server);
  box = document.body.appendChild(document.createElement("div"));
});
afterEach(() => { act(() => root.unmount()); box.remove(); vi.unstubAllGlobals(); });

async function until(check: () => unknown, label: string) {
  for (let i = 0; i < 150; i += 1) {
    if (check()) return;
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  }
  throw Error(`Timed out: ${label}\n${location.pathname}\n${box.textContent?.slice(0, 800)}`);
}
const shows = (text: string) => until(() => box.textContent?.includes(text), text);
async function type(name: string, value: string) {
  await until(() => box.querySelector(`[name="${name}"]`), name);
  await act(async () => {
    const input = box.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const click = (text: string) => act(async () =>
  [...box.querySelectorAll("button")].find((b) => !b.closest("[inert]") && (b.getAttribute("aria-label") ?? b.textContent)?.includes(text))!.click());
const submit = () => act(async () => box.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
async function signIn(password = PASSWORD) {
  await type("username", "asha@example.test");
  await type("password", password);
  await submit();
}

it("signs in with the server, survives a reload and never stores the password", async () => {
  await open("/employee/login");
  await signIn("wrong");
  await shows("Invalid email or password.");
  expect(location.pathname).toBe("/employee/login");
  await signIn();
  await until(() => location.pathname === "/employee/dashboard", "workspace");
  expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain(PASSWORD);
  act(() => root.unmount());
  await open("/employee/companies");
  await until(() => box.querySelector(".online"), "connected");
  expect(box.textContent).not.toContain("Sample data");
}, 15000);

it("keeps employees out of the CA side and lets a CA in", async () => {
  await open("/ca/login");
  await signIn();
  await shows("This account can't open the CA side.");
  expect(sessionStorage.getItem("mca-session")).toBeNull();
  role = "ca_partner";
  await signIn();
  await until(() => location.pathname === "/ca/approvals", "CA workspace");
  await shows("Filings for approval");
}, 15000);

it("returns to the login when the server ends the session", async () => {
  sessionStorage.setItem("mca-session", JSON.stringify({ workspace: "ca", name: "ravi@example.test", role: "ca_partner", accessToken: "real-token" }));
  expired = true;
  await open("/ca/approvals");
  await until(() => location.pathname === "/ca/login", "login");
  await shows("Your session ended. Sign in again.");
  expect(sessionStorage.getItem("mca-session")).toBeNull();
});

it("ignores a saved sample session", async () => {
  sessionStorage.setItem("mca-session", JSON.stringify({ workspace: "ca", name: "anyone" }));
  await open("/ca/approvals");
  await until(() => location.pathname === "/ca/login", "login");
});

it("sends account requests to the server and does not pretend to reset passwords", async () => {
  await open("/employee/login");
  await click("Forgot Password?");
  await shows("Ask your administrator to reset your password.");
  expect(box.querySelector('[name="email"]')).toBeNull();
  await click("Create Account");
  await type("fullName", "Asha Example");
  await type("username", "asha@example.test");
  await type("password", PASSWORD);
  await act(async () => {});
  const confirm = box.querySelector<HTMLInputElement>('[aria-label="Confirm Password"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(confirm, PASSWORD);
    confirm.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await submit();
  await shows("Request sent for review.");
  const call = server.mock.calls.find(([url]) => String(url).endsWith("/auth/register"))!;
  expect(JSON.parse(String(call[1]!.body))).toEqual({ email: "asha@example.test", password: PASSWORD, fullName: "Asha Example" });
});

it("lets an admin, and nobody else, approve an account request after confirming who it is", async () => {
  const session = (role: string) => sessionStorage.setItem("mca-session", JSON.stringify({ workspace: "employee", name: "a@example.test", role, accessToken: "real-token" }));
  session("ca_partner");
  await open("/employee/companies");
  await shows("Select company and financial year");
  expect(server.mock.calls.some(([url]) => String(url).includes("pending-users"))).toBe(false);
  act(() => root.unmount());
  role = "admin";
  session(role);
  await open("/employee/companies");
  await shows("new@example.test");
  const approve = () => [...box.querySelectorAll("button")].find((b) => b.textContent === "Approve account")!;
  expect(approve().disabled).toBe(true);
  await act(async () => box.querySelector<HTMLInputElement>('input[name="verified"]')!.click());
  await click("Approve account");
  await until(() => !box.textContent?.includes("new@example.test"), "request gone");
  await shows("New Person can sign in now.");
}, 15000);
