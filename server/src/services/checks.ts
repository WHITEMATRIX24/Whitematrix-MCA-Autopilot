import { isDeepStrictEqual } from "node:util";
import type { Prisma } from "@prisma/client";
import { validateFormPayload } from "@mca-autopilot/schemas";
import { metrics } from "../pipeline/mapping.js";

type Tx = Prisma.TransactionClient;
const json = (data: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(data));
const complete = [
  "auditorOpinion",
  "employeeDisclosure",
  "serviceCode",
  "boardMeetingCount",
  "boardMeetingDates",
];

export function financialIssues(v: Record<string, string>) {
  const errors: string[] = [];
  const amounts = new Map<string, bigint>();
  const additional = ["employeeBenefits", "depreciationExpense", "materialsConsumed", "stockPurchases", "inventoryChange", "managerialRemuneration", "insuranceExpense", "powerFuel"].filter(k=>v[k] !== undefined);
  const auditorLine = v.auditorPayments !== undefined ? "auditorPayments" : "auditFees";
  const required = metrics.filter(k=>k !== "auditFees" || auditorLine==="auditFees" || v.auditFees!==undefined);
  for (const k of new Set([...required,...additional,auditorLine])) {
    if (!/^-?\d{1,18}(?:\.\d{1,2})?$/.test(v[k] ?? "")) {
      errors.push(k + " needs a rupee amount");
      continue;
    }
    const [whole, frac = ""] = v[k].split(".");
    amounts.set(k, BigInt(whole + frac.padEnd(2, "0")));
  }
  function check(message: string, ...keys: string[]) {
    if (
      keys.every((k) => amounts.has(k)) &&
      amounts.get(keys[0]) !==
        keys.slice(1).reduce((sum, k) => sum + amounts.get(k)!, 0n)
    )
      errors.push(message);
  }
  check(
    "Assets must equal equity plus liabilities",
    "totalAssets",
    "totalEquity",
    "totalLiabilities",
  );
  check(
    "Income must reconcile with expenses, tax and profit",
    "totalIncome",
    "totalExpenses",
    "taxExpense",
    "profitAfterTax",
  );
  // An audit fee can be a component of payments to auditors. Never count both.
  if (amounts.has("auditFees") && amounts.has("auditorPayments") &&
      amounts.get("auditFees")! > amounts.get("auditorPayments")!)
    errors.push("Audit fees exceed total payments to auditors");
  check("Expense lines must reconcile to total expenses. Check missing categories or double counting.",
    "totalExpenses", "financeCosts", auditorLine, "otherExpenses", ...additional);
  if (v.boardMeetingDates) {
    const dates = v.boardMeetingDates.split(",").map((d) => d.trim());
    if (
      new Set(dates).size !== dates.length ||
      dates.length !== Number(v.boardMeetingCount) ||
      dates.some((d) => d < v.financialYearStart || d > v.financialYearEnd)
    )
      errors.push("Check meeting dates and count");
  }
  return errors;
}

// All writes take the company lock before calling this function. Approval checks
// the exact revision shown to the partner and recomputes from current evidence.
export async function check(
  tx: Tx,
  id: string,
  trigger: string,
  actorId?: string,
  expected?: number,
) {
  const filing = await tx.filing.findUniqueOrThrow({
    where: { id },
    include: {
      company: true,
      fields: { include: { selectedCandidate: true } },
      checks: { orderBy: { revision: "desc" }, take: 1 },
    },
  });
  if (filing.formType !== "AOC-4") return;
  const last = filing.checks[0],
    revision = (last?.revision ?? 0) + 1;
  const { companyId, financialYear: year } = filing;
  const period = await tx.financialYear.findUniqueOrThrow({
    where: { companyId_label: { companyId, label: year } },
  });
  const masters = await tx.masterVersion.findMany({
    where: {
      companyId,
      status: "verified",
      effectiveFrom: { lte: period.end },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: period.end } }],
    },
    orderBy: { recordKey: "asc" },
  });
  const docs = await tx.document.findMany({
    where: { companyId, yearLabel: year, archivedAt: null },
    select: {
      id: true,
      filename: true,
      sha256Checksum: true,
      processingStatus: true,
      scanStatus: true,
      filingLinks: { where: { filingId: id }, select: { id: true } },
    },
  });
  const values: Record<string, string> = {},
    pending: string[] = [],
    errors: string[] = [];
  const evidence: Record<string, unknown> = {};
  for (const field of filing.fields) {
    const k = field.fieldKey,
      c = field.selectedCandidate;
    const reviewed =
      ["approved", "edited"].includes(field.reviewStatus) &&
      field.validationStatus === "valid";
    if (field.validationStatus === "conflict") {
      errors.push("Resolve conflicting evidence for " + k);
      continue;
    }
    if (field.reviewStatus === "rejected") {
      evidence[k] = {
        review: "rejected",
        reviewer: field.reviewedById,
        at: field.reviewedAt,
      };
      continue;
    }
    const value = reviewed ? field.verifiedValue : c?.extractedValue;
    if (value) {
      values[k] = value;
      evidence[k] = {
        candidate: c?.id,
        reference: c?.sourceReference,
        review: field.reviewStatus,
        reviewer: field.reviewedById,
        at: field.reviewedAt,
        fact: field.sourceCompanyFactId,
      };
      if (!reviewed) {
        pending.push(k);
        if (!["valid","uncertain"].includes(field.validationStatus))
          errors.push("Correct invalid value for " + k);
      }
    }
  }
  const reused: Record<string, string> = {};
  for (const kind of ["company", "director", "auditor"]) {
    const active = masters.filter((m) => m.kind === kind);
    const selected = active.filter((m) => {
      const d = m.data as Record<string, string>;
      return (
        kind === "company" ||
        (kind === "director"
          ? d.din === values.directorDin
          : d.auditorFrn === values.auditorFrn)
      );
    });
    const row =
      active.length === 1
        ? active[0]
        : selected.length === 1
          ? selected[0]
          : null;
    if (!row) {
      errors.push("Select a verified " + kind + " for this period");
      continue;
    }
    if (
      row.documentId &&
      !(await tx.document.findFirst({
        where: {
          id: row.documentId,
          companyId,
          archivedAt: null,
          scanStatus: "clean",
        },
      }))
    )
      errors.push("Replace archived master evidence for " + kind);
    const data = row.data as Record<string, string>;
    for (const [source, target] of Object.entries({
      cin: "cin",
      companyName: "companyName",
      companyEmail: "companyEmail",
      registeredOffice: "registeredOffice",
      din: "directorDin",
      auditorName: "auditorName",
      auditorFrn: "auditorFrn",
      membershipNumber: "membershipNumber",
      adt1Srn: "adt1Srn",
    })) {
      if (!data[source]) continue;
      if (values[target] && values[target] !== data[source])
        errors.push("Master mismatch for " + target);
      else if (!values[target]) {
        values[target] = data[source];
        reused[target] = row.id;
      }
    }
  }
  if (filing.company.archivedAt || filing.archivedAt)
    errors.push("Archived filing or company");
  if (
    !docs.length ||
    docs.some(
      (d) =>
        !d.filingLinks.length ||
        d.scanStatus !== "clean" ||
        d.processingStatus !== "awaiting_review",
    )
  )
    errors.push("Finish processing or remove failed documents");
  if (
    values.financialYear !== year ||
    values.financialYearStart !== period.start.toISOString().slice(0, 10) ||
    values.financialYearEnd !== period.end.toISOString().slice(0, 10)
  )
    errors.push("Reporting period mismatch");
  for (const key of complete) if (!values[key]) errors.push("Missing " + key);
  for (const issue of validateFormPayload("AOC-4", values, filing.formVersion)
    .issues)
    errors.push(issue.fieldKey + " · " + issue.message);
  errors.push(...financialIssues(values));
  const approving = trigger === "approval";
  if (
    approving &&
    (!actorId ||
      !last ||
      last.trigger === "approval" ||
      last.revision !== expected ||
      errors.length ||
      !isDeepStrictEqual((last.snapshot as {values:unknown}).values, values) ||
      !isDeepStrictEqual((last.snapshot as {reused:unknown}).reused, reused))
  )
    throw Error("Refresh and resolve all checks before approval.");
  // One partner decision, one audit record. Materialize accepted values for existing
  // consumers without calling the individual review route or creating more revisions.
  if (approving) {
    const reviewedAt = new Date();
    for (const field of filing.fields) {
      const key = field.fieldKey;
      if (!pending.includes(key)) continue;
      const value = values[key];
      if (!field.selectedCandidate || !value) throw Error("Missing source");
      await tx.filingField.update({
        where: { id: field.id },
        data: { verifiedValue: value, reviewStatus: "approved", validationStatus: "valid",
          validationMessage: null, reviewedAt, reviewedById: actorId },
      });
      evidence[key] = { ...(evidence[key] as object), review: "approved",
        reviewer: actorId, at: reviewedAt, decision: "package", priorValidation: field.validationStatus };
    }
  }
  const snapshot = json({
    id,
    companyId,
    year,
    formVersion: filing.formVersion,
    rules: "pilot-2",
    ...(approving ? { approvedRevision: expected, acceptedTogether: pending } : {}),
    values,
    evidence,
    reused,
    master: masters.map((m) => ({
      id: m.id,
      version: m.version,
      data: m.data,
      verifiedBy: m.verifiedBy,
      verifiedAt: m.verifiedAt,
    })),
    documents: docs,
  });
  const result = await tx.filingCheck.create({
    data: {
      filingId: id,
      revision,
      trigger,
      actorId,
      automated: errors,
      pending: approving ? [] : pending,
      snapshot,
    },
  });
  await tx.filing.update({
    where: { id },
    data: { status: approving ? "approved" : "in_review" },
  });
  await tx.auditLog.create({
    data: {
      actorUserId: actorId,
      action: approving
        ? "filing.approved"
        : last?.trigger === "approval"
          ? "approval.invalidated"
          : "filing.checked",
      resourceId: id,
      resourceType: "filing",
      details: { revision, trigger, errorCount: errors.length },
    },
  });
  return result;
}

export async function recheck(
  tx: Tx,
  companyId: string,
  reason: string,
  actor: string,
  financialYear?: string,
) {
  const rows = await tx.filing.findMany({
    where: { companyId, formType: "AOC-4", archivedAt: null, financialYear },
    select: { id: true },
  });
  for (const row of rows) await check(tx, row.id, reason, actor);
}
