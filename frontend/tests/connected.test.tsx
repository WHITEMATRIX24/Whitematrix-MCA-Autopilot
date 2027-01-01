import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SESSION_ENDED } from "../src/api/client.js";
import { CaWorkspace } from "../src/pages/CaWorkspace.js";
import { EmployeeWorkspace } from "../src/pages/EmployeeWorkspace.js";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const company = { id: "c-1", name: "Connected Co", cin: "U72900MH2020PTC000099", companyType: "Private Limited", archivedAt: null };
let root: Root, box: HTMLDivElement, processingStatus: string, pagesStatus: number, blockers: string[], hasApprover: boolean, uploads: number, jobStatus: string;
const document1 = () => ({
  id: "d-1", companyId: "c-1", filename: "balance.xlsx", fileType: "xlsx", docType: "balance_sheet", fileSizeBytes: 10, pageCount: 1,
  scanStatus: "clean", processingStatus, uploadedAt: "2026-12-28T10:00:00Z", uploadedBy: { fullName: "Asha Employee" },
});
const field = {
  id: 106, section: "Balance sheet", label: "Total assets", status: "extracted", selectedValue: "12500000", warnings: [],
  candidates: [{ sourceLocation: "BS!C3", value: "12500000", method: "statement-v1", sourceDocumentId: "d-1", sourcePage: 1 }],
};
const server = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const path = String(input).replace("http://localhost:4000/api/v1", "").split("?")[0]!;
  if (path === "/health") return Response.json({ status: "ok" });
  if (path === "/companies") return Response.json({ companies: [company] });
  if (path.endsWith("/documents/d-1/pages")) return pagesStatus === 200
    ? Response.json({ pages: [{ pageNumber: 1, text: "Notes to accounts\nTotal assets | 1,25,00,000" }] })
    : Response.json({ error: "Session no longer valid." }, { status: pagesStatus });
  if (path.startsWith("/jobs/")) return Response.json({ job: { status: jobStatus, currentStage: null, errorMessage: null } });
  if (path.endsWith("/documents") && init?.method === "POST") return Response.json({ document: { id: "d-1" }, jobId: `j-${++uploads}` }, { status: 202 });
  if (path.endsWith("/documents")) return Response.json({ documents: [document1()] });
  if (path.endsWith("/facts")) return Response.json({ facts: [] });
  if (path.endsWith("/extraction-review")) return Response.json({ filing: null, fields: [], candidates: [] });
  if (path.endsWith("/employee-approval-status")) return Response.json({ filingId: "f-1", status: "in_review", hasApprover, latestEmployeeApproval: null });
  if (path.endsWith("/master")) return Response.json({ ...company, years: [], master: [] });
  if (path.endsWith("/aoc-mapping")) return Response.json({ totalFields: 564, statusCounts: {}, conflictCount: 0, fields: [] });
  if (path.endsWith("/aoc-validation")) return Response.json({
    approvalBlocked: false, severityCounts: {}, issueCount: 0, issues: [], checksSummary: { passedRuleIds: [], notExecutedRules: [] }, ruleVersion: "v1", aiNotice: "",
  });
  if (path.endsWith("/ca-review")) return Response.json({
    filingId: "f-1", status: "awaiting_ca_approval", latestRevision: 1, blockers, caApproval: null, latestReturn: null,
    employeeApproval: { id: "k-1", revision: 1, snapshot: { companyName: company.name, companyCin: company.cin, financialYear: "2025-26", datasetHash: "ab", actorEmail: "a@example.test", approvedAt: "2026-12-28T10:00:00Z", fields: [field], corrections: [] } },
  });
  if (path === "/ca-review/queue") return Response.json({ queue: [{
    filingId: "f-1", companyId: "c-1", companyName: company.name, companyCin: company.cin, financialYear: "2025-26", status: "awaiting_ca_approval",
    datasetRevision: 1, employeeEmail: "a@example.test", employeeApprovedAt: "2026-12-28T10:00:00Z", blockers, approvals: [],
  }] });
  return Response.json({});
});
beforeEach(() => {
  sessionStorage.clear();
  server.mockClear();
  processingStatus = "awaiting_review"; pagesStatus = 200; blockers = []; hasApprover = true; uploads = 0; jobStatus = "completed";
  vi.stubGlobal("fetch", server);
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); vi.unstubAllGlobals(); });

const until = async (check: () => unknown, label = "", tries = 200) => {
  for (let i = 0; i < tries; i += 1) {
    if (check()) return;
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  }
  throw Error(`Timed out: ${label}\n${box.textContent?.slice(0, 1500)}`);
};
const shows = (text: string, tries?: number) => until(() => box.textContent?.includes(text), text, tries);
const common = { go: () => {}, light: true, toggleLight: () => {}, onSignOut: () => {} };
const employee = (slug: string, role: string) => act(async () =>
  root.render(<EmployeeWorkspace {...common} path={`/employee/${slug}`} session={{ workspace: "employee", name: "asha", role, accessToken: "tok" }} />));
const ca = (path: string) => act(async () =>
  root.render(<CaWorkspace {...common} path={path} session={{ workspace: "ca", name: "ravi", role: "ca_partner", accessToken: "tok" }} />));
const button = (text: string) => [...box.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);

it("shows the CA the text of an Excel source and marks the submitted value in it", async () => {
  await ca("/ca/approvals/f-1");
  await shows("Notes to accounts");
  expect(box.querySelector(".sheet .found")?.textContent).toBe("Total assets | 1,25,00,000");
});

it("shows the CA what blocks a filing, in the list and on the filing", async () => {
  blockers = ["The filing changed after it was submitted."];
  await ca("/ca/approvals/f-1");
  await shows("The filing changed after it was submitted.");
  expect(box.querySelector<HTMLInputElement>('input[name="confirm"]')!.disabled).toBe(true);
});

it("names the person who uploaded a document and follows it until it is read", async () => {
  processingStatus = "processing";
  await employee("documents", "ca_associate");
  await shows("Uploaded by Asha Employee");
  processingStatus = "failed";
  await shows("Failed", 350);
}, 15000);

it("warns before submitting when no CA can open the company", async () => {
  hasApprover = false;
  await employee("submit", "ca_associate");
  await shows("No CA can open this company yet.");
});

it("offers to remove a company only to roles the server allows", async () => {
  await employee("companies", "ca_partner");
  await shows("Select company and financial year");
  expect(button("Remove")).toBeDefined();
  act(() => root.unmount());
  root = createRoot(box);
  await employee("companies", "ca_associate");
  await shows("Select company and financial year");
  expect(button("Remove")).toBeUndefined();
});

it("ends the session when a source page is refused", async () => {
  pagesStatus = 401;
  const ended = vi.fn();
  window.addEventListener(SESSION_ENDED, ended);
  await ca("/ca/approvals/f-1");
  await shows("Total assets");
  await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
  window.removeEventListener(SESSION_ENDED, ended);
  expect(ended).toHaveBeenCalled();
});

it("sends every chosen file before waiting for any to be read", async () => {
  jobStatus = "running";
  await employee("documents", "ca_associate");
  await shows("Uploaded by Asha Employee");
  const input = box.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { value: [new File(["a"], "one.csv"), new File(["b"], "two.csv")] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  await shows("Reading 1 of 2");
  expect(uploads).toBe(2);
  jobStatus = "completed";
  await until(() => !box.textContent?.includes("Reading "));
}, 15000);
