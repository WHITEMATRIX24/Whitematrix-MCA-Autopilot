// Answers the workspace's API calls in the browser until the backend is connected.
// All companies, people and figures are invented. State is kept in localStorage so an
// employee tab and a CA tab see the same filings.
import inventory from "../../../backend/app/pipeline/aoc_inventory.json";
import { annualLabels } from "@mca-autopilot/schemas";
import type { AocValidationIssue, CaSnapshot } from "./client.js";

type Kind = "accounts" | "auditor" | "board";
type Row = readonly [id: number, key: string, label: string, kind: Kind, page: number, value: string | number];
interface Doc { id: string; kind: Kind | null; filename: string; docType: string; size: number; uploadedAt: string; formats: string }
interface Decision { value: string | null; status: "approved" | "edited" | "rejected"; at: string }
interface Check {
  id: string; revision: number; trigger: "employee_approval" | "ca_final_approval" | "ca_returned";
  createdAt: string; actor: string; invalidatedAt: string | null;
  notes?: string; remarks?: string; fields?: NonNullable<CaSnapshot["fields"]>; issues?: AocValidationIssue[];
}
interface Filing {
  id: string; year: string; status: string; revision: number; changed: boolean;
  docs: Doc[]; decisions: Record<number, Decision>; checks: Check[];
}
interface Version {
  id: string; kind: string; recordKey: string; data: Record<string, string>; version: number; status: string;
  reason: string; location?: string; effectiveFrom: string; effectiveTo?: string;
  proposer: { fullName: string }; verifier?: { fullName: string }; verifiedAt?: string;
}
interface Company {
  id: string; name: string; cin: string; companyType: string; archivedAt: string | null; registeredAddress: string;
  scale: number; missing: number[]; master: Version[]; filings: Filing[]; facts: Fact[];
}
interface Fact { id: string; factKey: string; label: string; value: string; version: number; source: string; page: number; at: string }

const KEY = "mca-sample-v1";
const YEAR = "2025-26";
const EMPLOYEE = "Sample employee";
const CA = "Sample CA";
const fields = inventory as Array<{ id: number; section: string; field: string }>;

function rows(c: Company): Row[] {
  const n = (value: number) => value * c.scale;
  const all: Row[] = [
    [4, "companyName", "Company name", "accounts", 1, c.name],
    [7, "financialYearStart", "Financial year from", "accounts", 1, "2025-04-01"],
    [8, "financialYearEnd", "Financial year to", "accounts", 1, "2026-03-31"],
    [78, "inventory78", "Share capital", "accounts", 1, n(1_000_000)],
    [79, "inventory79", "Reserves and surplus", "accounts", 1, n(4_200_000)],
    [82, "inventory82", "Long-term borrowing", "accounts", 1, n(2_500_000)],
    [88, "inventory88", "Other trade creditors", "accounts", 1, n(1_800_000)],
    [89, "inventory89", "Other current liabilities", "accounts", 1, n(3_000_000)],
    [91, "inventory91", "Total equity and liabilities", "accounts", 1, n(12_500_000)],
    [92, "inventory92", "Property, plant and equipment", "accounts", 1, n(5_200_000)],
    [101, "inventory101", "Inventories", "accounts", 1, n(2_100_000)],
    [102, "inventory102", "Trade receivables", "accounts", 1, n(3_400_000)],
    [103, "inventory103", "Cash and equivalents", "accounts", 1, n(1_800_000)],
    [106, "totalAssets", "Total assets", "accounts", 1, n(12_500_000)],
    [329, "totalIncome", "Total income", "accounts", 2, n(18_400_000)],
    [335, "employeeBenefits", "Employee benefits", "accounts", 2, n(6_200_000)],
    [342, "otherExpenses", "Other expenses", "accounts", 2, n(9_000_000)],
    [343, "totalExpenses", "Total expenses", "accounts", 2, n(15_200_000)],
    [348, "inventory348", "Profit before tax", "accounts", 2, n(3_200_000)],
    [349, "taxExpense", "Current tax", "accounts", 2, n(800_000)],
    [355, "profitAfterTax", "Profit for the year", "accounts", 2, n(2_400_000)],
    [190, "netWorth", "Net worth", "accounts", 2, n(5_200_000)],
    [44, "auditorCount", "Number of auditors", "auditor", 1, 1],
    [48, "auditorName", "Audit firm", "auditor", 1, "Specimen & Associates"],
    [47, "auditorFrn", "Firm registration number", "auditor", 1, "000000W"],
    [58, "membershipNumber", "Membership number", "auditor", 1, "000000"],
    [1, "cin", "CIN", "board", 1, c.cin],
    [5, "registeredOffice", "Registered office", "board", 1, c.registeredAddress],
    [6, "companyEmail", "Company email", "board", 1, "accounts@example.test"],
    [9, "boardApprovalDate", "Statements approved by the Board", "board", 1, "2026-08-20"],
    [31, "agmHeld", "AGM held", "board", 1, "Yes"],
    [32, "agmDate", "AGM date", "board", 1, "2026-09-25"],
  ];
  return all.filter(([id]) => !c.missing.includes(id));
}
const FORM_KEYS: Record<number, string> = Object.fromEntries(
  rows({ missing: [], scale: 1 } as unknown as Company).map(([id, key]) => [id, key]),
);
const MANDATORY = [1, 4, 7, 8, 9, 31, 48, 91, 106, 355];

const line = (row: Row) => `${row[2]}: ${typeof row[5] === "number" ? row[5].toLocaleString("en-IN") : row[5]}`;
const label = (id: number) => fields[id - 1].field;
const nextId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;

function evidence(c: Company, f: Filing) {
  return rows(c).flatMap((row) => {
    const doc = f.docs.find((d) => d.kind === row[3]);
    return doc ? [{ row, doc }] : [];
  });
}

function values(c: Company, f: Filing): Record<number, string | null> {
  const found: Record<number, string | null> = Object.fromEntries(evidence(c, f).map(({ row }) => [row[0], String(row[5])]));
  for (const [id, decision] of Object.entries(f.decisions)) found[Number(id)] = decision.value;
  return found;
}

function mapped(c: Company, f: Filing) {
  const current = values(c, f);
  const found = new Map(evidence(c, f).map((e) => [e.row[0], e]));
  return fields.map(({ id, section, field }) => {
    const e = found.get(id);
    const value = current[id] || null;
    const missing = !value && (MANDATORY.includes(id) || (id === 32 && current[31] === "Yes"));
    return {
      id, section, label: field, selectedValue: value,
      status: f.decisions[id] && value ? "approved" : value ? "extracted" : missing ? "missing_information" : "requires_manual_input",
      warnings: [] as string[],
      candidates: e
        ? [{
            id: `${f.id}-${id}`, fieldKey: e.row[1], value: String(e.row[5]), sourceDocumentId: e.doc.id, sourcePage: e.row[4],
            sourceLocation: `${e.doc.filename}, page ${e.row[4]}`, method: "sample", origin: "deterministic" as const, confidence: 0.96,
          }]
        : [],
    };
  });
}

function validate(c: Company, f: Filing) {
  const v = values(c, f);
  const issues: AocValidationIssue[] = [];
  const passed: string[] = [];
  const skipped: Array<{ ruleId: string; reason: string }> = [];
  const issue = (ruleId: string, id: number, severity: AocValidationIssue["severity"], reason: string, rule: string, fix: string, difference: string | null = null) =>
    issues.push({
      ruleId, ruleVersion: "sample", formVersion: "sample", ruleStatus: "pending_ca_confirmation", category: "sample", severity,
      affectedFieldKey: label(id), inventoryId: id, sourceEvidence: [], extractedValue: v[id] ?? null, expectedRelationship: rule,
      actualValue: v[id] ?? null, difference, reason, correctiveAction: fix,
    });
  for (const id of v[31] === "Yes" ? [...MANDATORY, 32] : MANDATORY)
    if (!v[id]) issue("SAMPLE-REQUIRED", id, "missing_mandatory", `${label(id)} is missing.`, "A value is required", "Enter the value from the source document.");
  const sum = (ruleId: string, total: number, parts: Array<[number, 1 | -1]>, rule: string) => {
    const numbers = [total, ...parts.map(([id]) => id)].map((id) => (v[id] ? Number(v[id]!.replaceAll(",", "")) : NaN));
    if (numbers.some(Number.isNaN)) { skipped.push({ ruleId, reason: "A figure this check needs is missing or not a number." }); return; }
    const difference = numbers[0] - parts.reduce((acc, [, sign], i) => acc + sign * numbers[i + 1], 0);
    if (Math.abs(difference) < 0.005) passed.push(ruleId);
    else issue(ruleId, total, "blocking_error", `${rule} does not hold.`, rule, "Compare both figures with the accounts and correct the wrong one.", String(difference));
  };
  sum("SAMPLE-BALANCE", 106, [[91, 1]], "Total assets = total equity and liabilities");
  sum("SAMPLE-PROFIT", 348, [[329, 1], [343, -1]], "Profit before tax = total income − total expenses");
  sum("SAMPLE-TAX", 355, [[348, 1], [349, -1]], "Profit for the year = profit before tax − current tax");
  return { issues, passed, skipped, blocked: issues.length > 0 };
}

function blockers(c: Company, f: Filing): string[] {
  if (f.status !== "awaiting_ca_approval") return [];
  return [
    ...(f.changed ? ["The employee changed this filing after submitting it. It must be submitted again."] : []),
    ...validate(c, f).issues.map((i) => i.reason),
  ];
}

function edited(f: Filing) {
  f.revision += 1;
  f.changed = f.status === "awaiting_ca_approval";
  if (f.status !== "ready_for_filing") return;
  f.status = "extraction_review";
  for (const check of f.checks) if (check.trigger === "ca_final_approval") check.invalidatedAt ??= new Date().toISOString();
}

function record(c: Company, f: Filing, trigger: Check["trigger"], actor: string, extra: Partial<Check> = {}, createdAt = new Date().toISOString()) {
  f.revision += 1;
  const check: Check = {
    id: nextId("check"), revision: f.revision, trigger, actor, createdAt, invalidatedAt: null,
    // Blank fields are left out here and filled back in when read.
    ...(trigger === "ca_returned" ? {} : { fields: mapped(c, f).filter((x) => x.selectedValue || x.candidates.length), issues: validate(c, f).issues }),
    ...extra,
  };
  f.checks.unshift(check);
  f.status = { employee_approval: "awaiting_ca_approval", ca_final_approval: "ready_for_filing", ca_returned: "returned_for_correction" }[trigger];
  f.changed = false;
  return check;
}

function snapshot(c: Company, f: Filing, check: Check): CaSnapshot {
  const saved = new Map(check.fields?.map((x) => [x.id, x]));
  return {
    companyName: c.name, companyCin: c.cin, financialYear: f.year, formVersion: "sample", actorEmail: check.actor, approvedAt: check.createdAt, notes: check.notes,
    corrections: [...saved.values()].filter((x) => x.status === "approved").map((x) => ({ fieldKey: x.label, verifiedValue: x.selectedValue })),
    validationIssues: check.issues,
    fields: fields.map(({ id, section, field }) => saved.get(id) ??
      { id, section, label: field, status: "requires_manual_input", selectedValue: null, warnings: [], candidates: [] }),
  };
}

function newFiling(year: string): Filing {
  return { id: nextId("filing"), year, status: "extraction_review", revision: 1, changed: false, docs: [], decisions: {}, checks: [] };
}

function seed(): Company[] {
  const make = (n: number, name: string, cin: string, city: string, scale: number, missing: number[] = []): Company => {
    const f = newFiling(YEAR);
    f.id = `filing-${n}`;
    f.docs = ([
      ["accounts", "Audited accounts FY 2025-26.pdf", "financial_statement", 412_000],
      ["auditor", "Auditor report FY 2025-26.pdf", "auditor_report", 188_000],
      ["board", "Board report FY 2025-26.pdf", "board_report", 236_000],
    ] as const).map(([kind, filename, docType, size]) => ({
      id: `doc-${n}-${kind}`, kind, filename, docType, size, uploadedAt: "2026-12-14T05:30:00Z", formats: "digital_pdf",
    }));
    const version = (kind: string, recordKey: string, data: Record<string, string>): Version => ({
      id: `master-${n}-${kind}`, kind, recordKey, data, version: 1, status: "verified", reason: "Sample record", effectiveFrom: "2025-04-01",
      proposer: { fullName: EMPLOYEE }, verifier: { fullName: CA }, verifiedAt: "2026-12-10T05:30:00Z",
    });
    const registeredAddress = `1 Sample Street, ${city}`;
    return {
      id: `company-${n}`, name, cin, companyType: "Private Limited", archivedAt: null, registeredAddress, scale, missing, filings: [f], facts: [],
      master: [
        version("company", "company", { companyName: name, registeredOffice: registeredAddress, companyEmail: "accounts@example.test", companyType: "Private Limited" }),
        version("director", "director:00000001:2025-04-01", { directorName: "Sample Director", din: "00000001", designation: "Director" }),
        version("auditor", "auditor:000000W:2025-04-01", { auditorName: "Specimen & Associates", auditorFrn: "000000W", membershipNumber: "000000", signatory: "Sample Auditor", adt1Srn: "AA0000000" }),
      ],
    };
  };
  const list = [
    make(1, "Placeholder Tech Solutions Private Limited", "U72900MH2020PTC000001", "Mumbai", 1, [32]),
    make(2, "Sample Manufacturing Works Private Limited", "U28999DL2019PTC000002", "Delhi", 2),
    make(3, "Example Agro Foods Private Limited", "U15400KA2018PTC000003", "Bengaluru", 3),
    make(4, "Demo Textiles Private Limited", "U17200GJ2017PTC000004", "Surat", 4),
    make(5, "Specimen Logistics Private Limited", "U60200TN2016PTC000005", "Chennai", 5),
  ];
  const submit = (c: Company, at: string, notes?: string) => record(c, c.filings[0], "employee_approval", EMPLOYEE, { notes }, at);
  const [, ready, blocked, returned, approved] = list;
  submit(ready, "2026-12-22T06:10:00Z", "Accounts match the signed copy.");
  submit(blocked, "2026-12-21T09:40:00Z");
  blocked.filings[0].decisions[106] = { value: "37000000", status: "edited", at: "2026-12-23T04:15:00Z" };
  edited(blocked.filings[0]);
  submit(returned, "2026-12-18T07:00:00Z");
  record(returned, returned.filings[0], "ca_returned", CA, { remarks: "The AGM date does not match the notice. Please check it and submit again." }, "2026-12-19T10:20:00Z");
  submit(approved, "2026-12-15T06:00:00Z");
  record(approved, approved.filings[0], "ca_final_approval", CA, {}, "2026-12-16T11:30:00Z");
  approved.filings[0].decisions[6] = { value: "filings@example.test", status: "edited", at: "2026-12-17T05:00:00Z" };
  edited(approved.filings[0]);
  approved.filings[0].checks[0].invalidatedAt = "2026-12-17T05:00:00Z";
  submit(approved, "2026-12-17T06:00:00Z", "Company email updated.");
  record(approved, approved.filings[0], "ca_final_approval", CA, {}, "2026-12-18T12:05:00Z");
  return list;
}

let memory: string | null = null;
function load(): Company[] {
  try { memory = localStorage.getItem(KEY); } catch { /* Storage is off: keep this tab's copy. */ }
  try { if (memory) return JSON.parse(memory) as Company[]; } catch { /* Unreadable copy: start again. */ }
  const fresh = seed();
  save(fresh);
  return fresh;
}
function save(list: Company[]) {
  memory = JSON.stringify(list);
  try { localStorage.setItem(KEY, memory); } catch { /* Same as above. */ }
}

class Refused extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}

function signer(fallback: string) {
  try { return (JSON.parse(sessionStorage.getItem("mca-session") ?? "{}") as { name?: string }).name || fallback; }
  catch { return fallback; }
}

function handle(list: Company[], method: string, url: URL, body: Record<string, any>, form: FormData | null): unknown {
  const [, area, id, action, sub, verb] = url.pathname.split("/");
  const year = String(url.searchParams.get("financialYear") || form?.get("financialYear") || body.financialYear || "");
  const now = new Date().toISOString();

  if (area === "ca-review") return { queue: list.filter((c) => !c.archivedAt).flatMap((c) => c.filings.filter((f) => f.checks.length).map((f) => queueItem(c, f))) };
  if (area === "jobs") return { job: { status: "completed", currentStage: null, errorMessage: null } };
  if (area === "filings") return filingRequest(list, id, action, sub, verb, method, body);

  if (area === "companies" && !id) {
    if (method === "GET") return { companies: list.filter((c) => !c.archivedAt) };
    if (list.some((c) => c.cin === body.cin && !c.archivedAt)) throw new Refused("A company with this CIN already exists.");
    const company: Company = {
      id: nextId("company"), name: body.name, cin: body.cin, companyType: body.companyType, archivedAt: null,
      registeredAddress: body.registeredAddress ?? "", scale: 1, missing: [], master: [], filings: [newFiling(YEAR)], facts: [],
    };
    list.unshift(company);
    return { company };
  }

  const c = list.find((x) => x.id === id);
  if (area !== "companies" || !c) throw new Refused("Not found in the sample workspace.", 404);
  if (action === "archive") { c.archivedAt = now; return {}; }
  if (action === "facts") return { facts: c.facts.map(factRow) };
  if (action === "master") return master(c, method, body);

  const f = c.filings.find((x) => x.year === year) ?? (action === "documents" && sub ? c.filings.find((x) => x.docs.some((d) => d.id === sub)) : undefined);
  if (action === "documents" && method === "GET") return { documents: f ? f.docs.map((d) => document(c, d)) : [] };
  if (action === "extraction-review" && !f) return { filing: null, fields: [], candidates: [] };
  if (!f) throw new Refused(`Add financial year ${year} to this company first.`, 404);

  switch (action) {
    case "documents": {
      if (verb === "extract") return { jobId: "sample" };
      if (method === "DELETE") { f.docs = f.docs.filter((d) => d.id !== sub); edited(f); return {}; }
      const file = form!.get("file") as File;
      const type = String(form!.get("docType"));
      const doc: Doc = { id: nextId("doc"), kind: null, filename: file.name, docType: type, size: file.size, uploadedAt: now, formats: "" };
      f.docs.unshift(doc);
      edited(f);
      return { document: { id: doc.id }, jobId: "sample" };
    }
    case "extraction-review": return extraction(c, f);
    case "aoc-mapping": {
      const all = mapped(c, f);
      return {
        formType: "AOC-4", formVersion: "sample", financialYear: f.year, totalFields: all.length, statusCounts: tally(all.map((x) => x.status)),
        conflictCount: 0, ocrAnomalyCount: 0, priorYearRejectedCount: 0,
        fields: all.map(({ id, section, label, ...rest }) => ({
          ...rest, hasConflict: false, ocrNumericAnomaly: false, ocrReviewRequired: false,
          definition: { id, section, label, formVersion: "sample", populationMethod: "document_extraction", dataType: "text", expectedSources: [], manualInputRequired: false },
        })),
      };
    }
    case "aoc-validation": {
      const v = validate(c, f);
      return {
        companyId: c.id, companyCin: c.cin, financialYear: f.year, formVersion: "sample", ruleVersion: "sample checks", approvalBlocked: v.blocked,
        severityCounts: { blocking_error: 0, warning: 0, missing_mandatory: 0, conflict: 0, conditional_required: 0, ...tally(v.issues.map((i) => i.severity)) },
        issueCount: v.issues.length, issues: v.issues, checksSummary: { passedRuleIds: v.passed, notExecutedRules: v.skipped },
        aiNotice: "Sample checks only. The full rules run on the server.",
      };
    }
    case "aoc-coverage": return coverage(c, f);
    case "employee-approval-status": {
      const sent = f.checks.find((x) => x.trigger === "employee_approval");
      const back = f.checks.find((x) => x.trigger === "ca_returned");
      return {
        filingId: f.id, status: f.changed ? "extraction_review" : f.status, hasApprover: true, latestRevision: f.revision,
        latestEmployeeApproval: sent ? { id: sent.id, revision: sent.revision, actorId: sent.actor, createdAt: sent.createdAt } : null,
        latestReturn: back ? { id: back.id, revision: back.revision, createdAt: back.createdAt, snapshot: { remarks: back.remarks, returnedByEmail: back.actor, returnedAt: back.createdAt } } : null,
      };
    }
    case "aoc-fields": {
      decide(f, sub, { value: String(body.value ?? "").trim() || null, status: "edited", at: now });
      return {};
    }
    case "employee-approve-all": {
      if (validate(c, f).blocked) throw new Refused("Fix the blocking checks before submitting.");
      if (f.status === "ready_for_filing") throw new Refused("The CA has already approved this filing.");
      if (f.status === "awaiting_ca_approval" && !f.changed) throw new Refused("This filing is already with the CA.");
      const check = record(c, f, "employee_approval", signer(EMPLOYEE), { notes: body.notes });
      return { status: f.status, approval: { id: check.id, revision: check.revision, createdAt: check.createdAt } };
    }
    case "ca-review": {
      const sent = f.checks.find((x) => x.trigger === "employee_approval");
      const approvals = f.checks.filter((x) => x.trigger === "ca_final_approval")
        .map((x) => ({ id: x.id, revision: x.revision, createdAt: x.createdAt, snapshot: snapshot(c, f, x) }));
      const back = f.checks.find((x) => x.trigger === "ca_returned");
      return {
        filingId: f.id, status: f.status, latestRevision: f.revision, blockers: blockers(c, f), approvals, caApproval: approvals[0] ?? null,
        employeeApproval: sent ? { id: sent.id, revision: sent.revision, snapshot: snapshot(c, f, sent) } : null,
        latestReturn: back ? { snapshot: { remarks: back.remarks } } : null,
        history: f.checks.map(({ id, revision, trigger, createdAt }) => ({ id, revision, trigger, createdAt })),
      };
    }
    case "approved-filing-snapshot": {
      const approval = f.checks.find((x) => x.trigger === "ca_final_approval");
      if (f.status !== "ready_for_filing" || f.changed || !approval) {
        throw new Refused("This filing does not have a current CA approval.");
      }
      return { filingId: f.id, status: f.status, revision: approval.revision, snapshot: snapshot(c, f, approval) };
    }
    case "ca-final-approve-all": {
      if (f.status !== "awaiting_ca_approval") throw new Refused("This filing is not waiting for approval.");
      if (blockers(c, f).length) throw new Refused("Approval is blocked. Return the filing so the employee can fix it.");
      if (body.expectedRevision !== f.revision) throw new Refused("This filing has changed. Reload it before approving.");
      const check = record(c, f, "ca_final_approval", signer(CA));
      return { status: f.status, approval: { id: check.id, revision: check.revision, approvedAt: check.createdAt } };
    }
    case "ca-return-for-correction": {
      if (f.status !== "awaiting_ca_approval") throw new Refused("This filing is not waiting for approval.");
      if (String(body.remarks ?? "").trim().length < 5) throw new Refused("Say what needs correcting.", 400);
      record(c, f, "ca_returned", signer(CA), { remarks: body.remarks });
      return { status: f.status };
    }
  }
  throw new Refused("This action is not available with sample data.", 404);
}

function decide(f: Filing, key: string, decision: Decision) {
  const id = Number(Object.entries(FORM_KEYS).find(([, k]) => k === key)?.[0] ?? /^inventory(\d+)$/.exec(key)?.[1]);
  if (!fields[id - 1]) throw new Refused("Unknown field.", 404);
  f.decisions[id] = decision;
  edited(f);
}

const tally = (items: string[]) => items.reduce<Record<string, number>>((acc, x) => ({ ...acc, [x]: (acc[x] ?? 0) + 1 }), {});

function queueItem(c: Company, f: Filing) {
  const last = (trigger: Check["trigger"]) => f.checks.find((x) => x.trigger === trigger);
  return {
    filingId: f.id, companyId: c.id, companyName: c.name, companyCin: c.cin, financialYear: f.year, status: f.status, datasetRevision: f.revision,
    employeeEmail: last("employee_approval")?.actor ?? null, employeeApprovedAt: last("employee_approval")?.createdAt ?? null,
    caApprovedAt: last("ca_final_approval")?.createdAt ?? null, lastReturnRemarks: last("ca_returned")?.remarks ?? null, blockers: blockers(c, f),
    approvals: f.checks.filter((x) => x.trigger === "ca_final_approval")
      .map((x) => ({ revision: x.revision, approvedAt: x.createdAt, approvedBy: x.actor, invalidatedAt: x.invalidatedAt })),
  };
}

function document(c: Company, d: Doc) {
  const pages = d.kind
    ? [1, 2].map((page) => ({ pageNumber: page, text: rows(c).filter((r) => r[3] === d.kind && r[4] === page).map(line).join("\n") })).filter((p) => p.text)
    : [{ pageNumber: 1, text: "Uploaded files are listed but not read while the sample data is in use." }];
  return {
    id: d.id, companyId: c.id, filename: d.filename, fileType: d.filename.split(".").pop()?.toLowerCase().replace("jpeg", "jpg") ?? "pdf",
    docType: d.docType, detectedLabels: [d.docType], detectedFormat: d.formats || undefined, fileSizeBytes: d.size, pageCount: pages.length,
    scanStatus: "clean", processingStatus: "awaiting_review", uploadedAt: d.uploadedAt, uploadedBy: { fullName: EMPLOYEE }, ocrMetadata: { pages },
  };
}

function extraction(c: Company, f: Filing) {
  const found = new Map(evidence(c, f).map((e) => [e.row[0], e]));
  const candidates = [...found.values()].map(({ row, doc }) => ({
    id: `${f.id}-${row[0]}`, fieldKey: row[1], extractedValue: String(row[5]), confidenceScore: 0.96, sourcePage: row[4],
    candidateStatus: "pending", sourceReference: { snippet: line(row) }, document: { id: doc.id, filename: doc.filename },
  }));
  return {
    filing: { id: f.id }, candidates,
    fields: Object.entries(FORM_KEYS).map(([n, key]) => {
      const id = Number(n);
      const decision = f.decisions[id];
      const candidate = candidates.find((x) => x.fieldKey === key);
      const missing = !(decision ? decision.value : candidate);
      return {
        id: `${f.id}-${id}`, filingId: f.id, fieldKey: key, fieldLabel: annualLabels[key] ?? label(id), section: "Company Details",
        verifiedValue: decision?.value ?? null, validationStatus: missing ? "missing" : "valid", validationMessage: missing ? "No value found in the documents." : null,
        reviewStatus: decision?.status ?? "pending", reviewedAt: decision?.at ?? null, reviewedBy: decision ? { fullName: EMPLOYEE } : null,
        selectedCandidate: candidate ?? null,
      };
    }),
  };
}

function coverage(c: Company, f: Filing) {
  const list = mapped(c, f).map((x) => {
    const e = x.candidates[0];
    const status = x.status === "approved" || x.status === "extracted" ? "extracted_unverified" : x.status;
    return {
      id: x.id, section: x.section, field: x.label, expectedSource: e ? e.sourceLocation : "Entered by hand", verification: "", applicability: "", missingPolicy: "",
      populationMethod: e ? "document_extraction" : "manual_ca_input", status, extractedValue: e?.value ?? null, verifiedValue: f.decisions[x.id]?.value ?? null,
      candidateCount: x.candidates.length, distinctValues: e ? [e.value] : [], reviewStatus: f.decisions[x.id]?.status ?? null, validationMessage: null,
      sourceReferences: e ? [{ documentId: e.sourceDocumentId, filename: e.sourceLocation.split(", page")[0], page: e.sourcePage, location: null, snippet: null, rawValue: e.value }] : [],
    };
  });
  const zero = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, 0]));
  return {
    company: { id: c.id, name: c.name, cin: c.cin }, financialYear: f.year, filing: { id: f.id, formType: "AOC-4", formVersion: "sample", financialYear: f.year, status: f.status },
    documentCount: f.docs.length, hasCompletedExtraction: f.docs.length > 0, totalFields: list.length, fields: list,
    statusCounts: { ...zero(["awaiting_extraction", "extracted_unverified", "missing_information", "conflicting_values", "awaiting_calculation", "requires_manual_input", "not_applicable", "ca_verified"]), ...tally(list.map((x) => x.status)) },
    methodCounts: { ...zero(["document_extraction", "company_master", "rule_based_calculation", "conditional_field", "mca_portal_lookup", "manual_ca_input", "attachment_or_declaration"]), ...tally(list.map((x) => x.populationMethod)) },
    sections: [...new Set(list.map((x) => x.section))].map((section) => {
      const inside = list.filter((x) => x.section === section);
      const count = (status: string) => inside.filter((x) => x.status === status).length;
      return { section, total: inside.length, verified: 0, extracted: count("extracted_unverified"), conflicts: 0, missing: count("missing_information") };
    }),
  };
}

function factRow(x: Fact) {
  return {
    id: x.id, companyId: "", factKey: x.factKey, factValue: { value: x.value, label: x.label }, financialYear: YEAR, version: x.version, isCurrent: true,
    sourcePage: x.page, verifiedAt: x.at, sourceDocument: { filename: x.source }, verifiedBy: { fullName: EMPLOYEE },
  };
}

function filingRequest(list: Company[], id: string, action: string, key: string, verb: string, method: string, body: Record<string, any>) {
  const c = list.find((x) => x.filings.some((f) => f.id === id));
  const f = c?.filings.find((x) => x.id === id);
  if (!c || !f) throw new Refused("Filing not found.", 404);
  if (action === "checks" && method === "GET") {
    const current = Object.fromEntries(Object.entries(values(c, f)).filter(([, v]) => v).map(([n, v]) => [FORM_KEYS[Number(n)] ?? label(Number(n)), v]));
    const decided = Object.keys(f.decisions).map((n) => FORM_KEYS[Number(n)]);
    return {
      current: {
        revision: f.revision, trigger: "extraction", automated: validate(c, f).issues.map((i) => i.reason),
        pending: Object.keys(current).filter((k) => !decided.includes(k)), snapshot: { year: f.year, values: current, reused: {} },
      },
    };
  }
  if (action !== "fields") throw new Refused("This action is not available with sample data.", 404);
  const now = new Date().toISOString();
  const row = rows(c).find((r) => r[1] === key);
  if (verb === "promote") {
    const value = values(c, f)[Number(Object.entries(FORM_KEYS).find(([, k]) => k === key)?.[0])];
    if (!value) throw new Refused("There is no value to save.");
    const old = c.facts.find((x) => x.factKey === key);
    c.facts = [{
      id: nextId("fact"), factKey: key, label: annualLabels[key] ?? key, value, version: (old?.version ?? 0) + 1,
      source: f.docs.find((d) => d.kind === row?.[3])?.filename ?? "Manual entry", page: row?.[4] ?? 1, at: now,
    }, ...c.facts.filter((x) => x !== old)];
    return {};
  }
  decide(f, key, body.action === "reject" ? { value: null, status: "rejected", at: now }
    : body.action === "correct" ? { value: String(body.correctedValue ?? "").trim() || null, status: "edited", at: now }
      : { value: row ? String(row[5]) : null, status: "approved", at: now });
  return {};
}

function master(c: Company, method: string, body: Record<string, any>) {
  if (method === "POST") {
    if (body.action === "year") {
      if (!/^\d{4}-\d{2}$/.test(body.label)) throw new Refused("Enter the year as 2025-26.", 400);
      if (c.filings.some((f) => f.year === body.label)) throw new Refused("That year already exists.");
      c.filings.push(newFiling(body.label));
    } else if (body.action === "propose") {
      const { kind, ...data } = body.data as Record<string, string>;
      const recordKey = kind === "company" ? "company" : `${kind}:${data.din || data.auditorFrn}:${body.effectiveFrom}`;
      c.master.unshift({
        id: nextId("master"), kind, recordKey, data, version: Number(body.base) + 1, status: "pending", reason: body.reason, location: body.location,
        effectiveFrom: body.effectiveFrom, effectiveTo: body.effectiveTo, proposer: { fullName: signer(EMPLOYEE) },
      });
    } else throw new Refused("This action is not available with sample data.", 403);
  }
  return { ...c, pan: "", incorporationDate: "", years: c.filings.map((f) => ({ label: f.year })) };
}

export async function sampleRequest(path: string, init?: RequestInit): Promise<Response> {
  const list = load();
  const method = init?.method ?? "GET";
  const form = init?.body instanceof FormData ? init.body : null;
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
  try {
    const result = handle(list, method, new URL(path, "http://sample"), body, form);
    if (method !== "GET") save(list);
    return Response.json(result);
  } catch (error) {
    if (error instanceof Refused) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
