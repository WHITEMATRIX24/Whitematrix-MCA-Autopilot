import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/App.js";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const PASSWORD = "correct-horse-battery";
let root: Root, box: HTMLDivElement, role: string, expired: boolean, first: boolean, accounts: any[];
const server = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const path = String(input).replace("http://localhost:4000/api/v1", "");
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  if (path === "/auth/login") return body.password === PASSWORD
    ? Response.json({ accessToken: "real-token", role }) : Response.json({ error: "Invalid email or password." }, { status: 401 });
  if (path === "/auth/setup") return Response.json({ firstAccount: first });
  if (path === "/auth/register") return first ? Response.json({ active: true, message: "Created." }, { status: 201 })
    : Response.json({ active: false, message: "Request sent for review." }, { status: 202 });
  if (path === "/health") return Response.json({ status: "ok" });
  if (expired || new Headers(init?.headers).get("Authorization") !== "Bearer real-token") return Response.json({ error: "Invalid or expired authentication token." }, { status: 401 });
  if (path.startsWith("/auth/accounts")) {
    if (role !== "admin") return Response.json({ error: "Administrator access required." }, { status: 403 });
    const [, , , id, action] = path.split("/");
    const found = accounts.find((a) => a.id === id);
    if (action === "approve") Object.assign(found, { role: body.role, isActive: true, waiting: false });
    else if (action === "active") Object.assign(found, { isActive: body.isActive, waiting: false });
    else if (init?.method === "POST" && !id) {
      if (accounts.some((a) => a.email === body.email)) return Response.json({ error: "That email already has an account or a request." }, { status: 409 });
      accounts.push({ id: "u-2", ...body, isActive: true, waiting: false });
    }
    return Response.json({ accounts });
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
  first = false;
  accounts = [
    { id: "u-0", email: "asha@example.test", fullName: "Asha Admin", role: "admin", isActive: true, waiting: false },
    { id: "u-1", email: "new@example.test", fullName: "New Person", role: "ca_partner", isActive: false, waiting: true },
  ];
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

async function fillSignUp() {
  await type("fullName", "Asha Example");
  await type("username", "asha@example.test");
  await type("password", PASSWORD);
  await type("confirmPassword", PASSWORD);
}
const sent = (path: string) => server.mock.calls.filter(([url, init]) => String(url).endsWith(path) && init?.method === "POST").map(([, init]) => JSON.parse(String(init!.body)));

it("sends account requests to the server and does not pretend to reset passwords", async () => {
  await open("/ca/login");
  await click("Forgot Password?");
  await shows("Ask your administrator to reset your password.");
  expect(box.querySelector('[name="email"]')).toBeNull();
  await click("Create Account");
  await fillSignUp();
  await submit();
  await shows("Request sent for review.");
  expect(sent("/auth/register")).toEqual([{ email: "asha@example.test", password: PASSWORD, fullName: "Asha Example", role: "ca_partner" }]);
  expect(location.pathname).toBe("/ca/login");
});

it("opens on Create Account when there is no administrator, and signs the first one in", async () => {
  first = true; role = "admin";
  await open("/ca/login");
  await shows("There is no administrator yet.");
  await until(() => box.querySelector("h1")?.textContent === "Create Account", "sign-up form");
  await fillSignUp();
  await submit();
  await until(() => location.pathname === "/employee/dashboard", "workspace");
  await until(() => box.querySelector('button[aria-label^="Accounts"]'), "accounts menu");
}, 15000);

it("keeps the Accounts page to administrators", async () => {
  sessionStorage.setItem("mca-session", JSON.stringify({ workspace: "employee", name: "a@example.test", role: "ca_partner", accessToken: "real-token" }));
  await open("/employee/accounts");
  await until(() => location.pathname === "/employee/dashboard", "dashboard");
  expect(box.querySelector('button[aria-label^="Accounts"]')).toBeNull();
  expect(server.mock.calls.some(([url]) => String(url).includes("/auth/accounts"))).toBe(false);
});

it("lets an administrator approve, add and block people", async () => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event("close")); };
  role = "admin";
  sessionStorage.setItem("mca-session", JSON.stringify({ workspace: "employee", name: "Asha@example.test", role, accessToken: "real-token" }));
  await open("/employee/accounts");
  await shows("Waiting for your approval");
  await until(() => box.querySelector('button[aria-label="Accounts, 1 to review"]'), "badge");
  const approve = () => [...box.querySelectorAll("button")].find((b) => b.textContent === "Approve")!;
  expect(approve().disabled).toBe(true);
  await act(async () => box.querySelector<HTMLInputElement>('input[name="verified"]')!.click());
  await click("Approve");
  await shows("New Person can sign in now.");
  expect(sent("/approve")).toEqual([{ role: "ca_partner", verifiedFirmMember: true }]);
  expect(box.textContent).not.toContain("Waiting for your approval");
  expect(box.querySelector('[aria-label="Block Asha Admin"]')).toBeNull();

  const dialogSubmit = () => act(async () => box.querySelector<HTMLButtonElement>('dialog button[type="submit"]')!.click());
  await click("Add account");
  await type("newName", "Ravi Staff");
  await type("newEmail", "new@example.test");
  await type("newPassword", PASSWORD);
  await type("repeatPassword", "something-else-123");
  await dialogSubmit();
  await shows("The two passwords do not match.");
  await type("repeatPassword", PASSWORD);
  await dialogSubmit();
  await shows("That email already has an account or a request.");
  await type("newEmail", "ravi@example.test");
  await dialogSubmit();
  await shows("Ravi Staff can sign in now.");
  expect(box.querySelector("dialog")).toBeNull();
  expect(sent("/auth/accounts").at(-1)).toEqual({ fullName: "Ravi Staff", email: "ravi@example.test", role: "ca_associate", password: PASSWORD });

  await click("Block New Person");
  await shows("Block New Person?");
  await dialogSubmit();
  await shows("New Person can no longer sign in.");
  expect(sent("/active")).toEqual([{ isActive: false }]);
}, 15000);
