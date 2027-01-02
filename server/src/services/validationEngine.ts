import { applyReviewedValues, type MappingCandidateInput } from "./aocMappingEngine.js";
import {
  runCrossDocumentIntelligence,
  type CrossDocIssue,
} from "./crossDocumentIntelligence.js";

/**
 * Phase 6 — Deterministic Financial & Statutory Validation Engine (AOC-4 v3-2025.07).
 * - Exact fixed-point BigInt Decimal arithmetic (4 decimal places) — zero IEEE-754 float drift.
 * - Zero AI authority: Gemini/OpenAI may only explain issues, never override outcomes.
 * - Never modifies extracted financial values to make totals balance.
 * - Marks unverified statutory rules explicitly as `pending_ca_confirmation`.
 */

export const VALIDATION_RULE_VERSION = "aoc4-validation-v1.0";
export const VALIDATION_FORM_VERSION = "v3-2025.07";

export type ValidationSeverity =
  | "blocking_error"
  | "warning"
  | "info"
  | "missing_mandatory"
  | "conditional_required"
  | "conflict";

export type RuleVerificationStatus = "verified_mca" | "pending_ca_confirmation";

export interface ValidationEvidenceRef {
  documentId?: string | null;
  location: string;
  value: string | null;
  method: string;
  financialPeriod?: string | null;
  unit?: string | null;
}

export interface ValidationIssue {
  ruleId: string;
  ruleVersion: string;
  formVersion: string;
  ruleStatus: RuleVerificationStatus;
  category: "financial" | "statutory" | "conditional" | "cross_document" | "document";
  severity: ValidationSeverity;
  affectedFieldKey: string;
  inventoryId?: number | null;
  sourceEvidence: ValidationEvidenceRef[];
  extractedValue: string | null;
  expectedRelationship: string;
  actualValue: string | null;
  difference: string | null;
  reason: string;
  correctiveAction: string;
}

export interface ValidationDocumentInput {
  id: string;
  fileType: string;
  processingStatus: string;
  scanStatus: string;
  docType?: string;
}

export interface ValidationReport {
  companyId: string;
  companyCin: string;
  financialYear: string;
  formType: "AOC-4";
  formVersion: string;
  ruleVersion: string;
  approvalBlocked: boolean;
  severityCounts: Record<ValidationSeverity, number>;
  issueCount: number;
  issues: ValidationIssue[];
  checksSummary: {
    passedRuleIds: string[];
    notExecutedRules: Array<{ ruleId: string; reason: string }>;
  };
  pendingTracking: {
    missingPublicDepositIds: number[];
    missingOpeningPaidUpIds: number[];
    missingDirectorsKmpChangeIds: number[];
    hasAuditorFrnConflict: boolean;
    ocrNumericErrorCount: number;
  };
  aiNotice: string;
}

// Fixed-point Decimal helpers (scale = 10^4 so amounts and EPS like 8.741 are exact)
const SCALE = 10_000n;
const RUPEE_ROUNDING_TOLERANCE = 10_000n; // ₹1.00
const EPS_ROUNDING_TOLERANCE = 5_000n; // ₹0.50

export function parseExactDecimal(raw: string | null | undefined): bigint | null {
  if (raw === null || raw === undefined) return null;
  let text = String(raw).trim().replace(/^(?:INR|Rs\.?|₹)\s*/i, "").replace(/,/g, "");
  if (!text || text === "-") return null;
  let neg = false;
  if (text.startsWith("(") && text.endsWith(")")) {
    neg = true;
    text = text.slice(1, -1).trim();
  }
  if (text.startsWith("-") || text.startsWith("−")) {
    neg = true;
    text = text.slice(1).trim();
  }
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const [whole, frac = ""] = text.split(".");
  if (frac.length > 4) {
    const keep = frac.slice(0, 4);
    const roundDigit = Number(frac[4]);
    let scaled = BigInt(whole + keep);
    if (roundDigit >= 5) scaled += 1n;
    return neg ? -scaled : scaled;
  }
  const scaled = BigInt(whole + frac.padEnd(4, "0"));
  return neg ? -scaled : scaled;
}

export function formatExactDecimal(scaled: bigint): string {
  const neg = scaled < 0n;
  const abs = neg ? -scaled : scaled;
  const whole = abs / SCALE;
  const frac = abs % SCALE;
  if (frac === 0n) return `${neg ? "-" : ""}${whole.toString()}`;
  const fracStr = frac.toString().padStart(4, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole.toString()}.${fracStr}`;
}

function toEvidenceRef(c: MappingCandidateInput): ValidationEvidenceRef {
  return {
    documentId: c.sourceDocumentId,
    location: c.sourceLocation,
    value: c.value,
    method: c.method,
    financialPeriod: c.financialPeriod,
    unit: c.unit,
  };
}

function absBigInt(n: bigint): bigint {
  return n < 0n ? -n : n;
}

function isValidCin(cin: string): boolean {
  return /^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/.test(cin.trim().toUpperCase());
}

function isValidDin(din: string): boolean {
  return /^\d{8}$/.test(din.trim());
}

function isValidIsoDate(d: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(d.trim());
}

function mapCrossDocSeverity(issue: CrossDocIssue): ValidationSeverity {
  if (issue.type === "duplicate_information") return "info";
  if (
    issue.type === "auditor_frn_conflict" ||
    issue.type === "conflicting_amounts"
  ) {
    return "conflict";
  }
  if (issue.severity === "error") return "blocking_error";
  if (issue.severity === "warning") return "warning";
  return "info";
}

function makeIssue(
  partial: Omit<ValidationIssue, "ruleVersion" | "formVersion">,
): ValidationIssue {
  return {
    ruleVersion: VALIDATION_RULE_VERSION,
    formVersion: VALIDATION_FORM_VERSION,
    ...partial,
  };
}

export function runValidationEngine(params: {
  companyId: string;
  companyCin: string;
  financialYear: string;
  candidates: MappingCandidateInput[];
  values?: Record<string, string>;
  documents?: ValidationDocumentInput[];
}): ValidationReport {
  const issues: ValidationIssue[] = [];
  const passedRuleIds: string[] = [];
  const notExecutedRules: Array<{ ruleId: string; reason: string }> = [];
  const expectedCin = params.companyCin.trim().toUpperCase();
  const fyStart = `${params.financialYear.slice(0, 4)}-04-01`;
  const fyEndYear = Number(params.financialYear.slice(0, 4)) + 1;
  const fyEnd = `${fyEndYear}-03-31`;

  // Filter strictly to non-rejected current-year candidates for value checks
  const currentCandidates = applyReviewedValues(
    params.candidates, params.values ?? {}, params.financialYear,
  ).filter(
    (c) =>
      c.reviewStatus !== "rejected" &&
      c.value !== null &&
      c.value.trim() !== "" &&
      (!c.financialPeriod || c.financialPeriod === params.financialYear),
  );

  // Lookup helpers
  const byKey = new Map<string, MappingCandidateInput[]>();
  const byInv = new Map<number, MappingCandidateInput[]>();
  for (const c of currentCandidates) {
    const kl = byKey.get(c.fieldKey) ?? [];
    kl.push(c);
    byKey.set(c.fieldKey, kl);
    if (c.inventoryId) {
      const il = byInv.get(c.inventoryId) ?? [];
      il.push(c);
      byInv.set(c.inventoryId, il);
    }
  }

  const pickOne = (keys: string[], invIds: number[] = []) => {
    const matches = new Set<MappingCandidateInput>();
    for (const k of keys) for (const candidate of byKey.get(k) ?? []) matches.add(candidate);
    for (const id of invIds) for (const candidate of byInv.get(id) ?? []) matches.add(candidate);
    const unique = [...new Set([...matches].map((m) => m.value!.trim()))];
    if (unique.length === 1) {
      return { value: unique[0], refs: [...matches].map(toEvidenceRef) };
    }
    return null;
  };

  const pickDec = (keys: string[], invIds: number[] = []) => {
    const found = pickOne(keys, invIds);
    if (!found) return null;
    const dec = parseExactDecimal(found.value);
    return dec === null ? null : { dec, raw: found.value, refs: found.refs };
  };

  const checkEquation = (opts: {
    ruleId: string;
    ruleStatus: RuleVerificationStatus;
    fieldKey: string;
    inventoryId?: number;
    label: string;
    lhs: { dec: bigint; raw: string; refs: ValidationEvidenceRef[] } | null;
    rhsSum: bigint;
    rhsRefs: ValidationEvidenceRef[];
    rhsReady: boolean;
    tolerance?: bigint;
    correctiveAction: string;
  }) => {
    if (!opts.lhs || !opts.rhsReady) {
      notExecutedRules.push({
        ruleId: opts.ruleId,
        reason: `Missing required component(s) for ${opts.label}.`,
      });
      return;
    }
    const diff = opts.lhs.dec - opts.rhsSum;
    const absDiff = absBigInt(diff);
    const tol = opts.tolerance ?? RUPEE_ROUNDING_TOLERANCE;
    if (absDiff === 0n) {
      passedRuleIds.push(opts.ruleId);
      return;
    }
    issues.push(
      makeIssue({
        ruleId: opts.ruleId,
        ruleStatus: opts.ruleStatus,
        category: "financial",
        severity: absDiff <= tol ? "warning" : "blocking_error",
        affectedFieldKey: opts.fieldKey,
        inventoryId: opts.inventoryId,
        sourceEvidence: [...opts.lhs.refs, ...opts.rhsRefs],
        extractedValue: formatExactDecimal(opts.lhs.dec),
        expectedRelationship: opts.label,
        actualValue: `${formatExactDecimal(opts.lhs.dec)} vs ${formatExactDecimal(opts.rhsSum)}`,
        difference: formatExactDecimal(diff),
        reason:
          absDiff <= tol
            ? `Small rounding difference of ${formatExactDecimal(absDiff)} within ₹${formatExactDecimal(tol)} tolerance.`
            : `${opts.label} does not reconcile (difference: ${formatExactDecimal(diff)}).`,
        correctiveAction: opts.correctiveAction,
      }),
    );
  };

  // --- 1. Cross-Document Intelligence Checks ---
  const xdoc = runCrossDocumentIntelligence({
    companyCin: expectedCin,
    financialYear: params.financialYear,
    candidates: params.candidates,
    values: params.values,
  });
  for (const ci of xdoc.issues) {
    issues.push(
      makeIssue({
        ruleId: `STAT-XDOC-${ci.type.toUpperCase()}`,
        ruleStatus: "verified_mca",
        category: "cross_document",
        severity: mapCrossDocSeverity(ci),
        affectedFieldKey: ci.fieldKey,
        inventoryId: ci.inventoryId,
        sourceEvidence: ci.evidenceRefs,
        extractedValue: ci.evidenceRefs[0]?.value ?? null,
        expectedRelationship: "Cross-document consistency",
        actualValue: ci.evidenceRefs.map((e) => e.value ?? "∅").join(" vs "),
        difference: null,
        reason: ci.message,
        correctiveAction:
          ci.type === "auditor_frn_conflict"
            ? "Verify the auditor FRN/membership number against ADT-1 before approval."
            : "Inspect all referenced source documents and resolve the discrepancy manually.",
      }),
    );
  }

  // --- 2. Financial Validation Rules (Exact BigInt Decimal Arithmetic) ---
  const totalAssets = pickDec(["totalAssets"], [106]);
  const totalEquity = pickDec(["totalEquity"]);
  const totalLiab = pickDec(["totalLiabilities"]);
  const combinedTotal = pickDec(["combinedTotal"], [91]);

  if (totalAssets && totalEquity && totalLiab) {
    checkEquation({
      ruleId: "FIN-BS-001",
      ruleStatus: "verified_mca",
      fieldKey: "totalAssets",
      inventoryId: 106,
      label: "Total Assets = Total Equity + Total Liabilities",
      lhs: totalAssets,
      rhsSum: totalEquity.dec + totalLiab.dec,
      rhsRefs: [...totalEquity.refs, ...totalLiab.refs],
      rhsReady: true,
      correctiveAction: "Reconcile Balance Sheet asset and equity/liability totals against audited statements.",
    });
  } else if (totalAssets && combinedTotal) {
    checkEquation({
      ruleId: "FIN-BS-001",
      ruleStatus: "verified_mca",
      fieldKey: "totalAssets",
      inventoryId: 106,
      label: "Total Assets = Total Equity & Liabilities",
      lhs: totalAssets,
      rhsSum: combinedTotal.dec,
      rhsRefs: combinedTotal.refs,
      rhsReady: true,
      correctiveAction: "Verify Balance Sheet totals against audited financial statements.",
    });
  }

  // Current + Non-Current Assets = Total Assets
  const currentAssets = pickDec(["currentAssets"]);
  const nonCurrentAssets = pickDec(["nonCurrentAssets"]);
  if (totalAssets && currentAssets && nonCurrentAssets) {
    checkEquation({
      ruleId: "FIN-BS-002",
      ruleStatus: "verified_mca",
      fieldKey: "totalAssets",
      inventoryId: 106,
      label: "Total Assets = Non-Current Assets + Current Assets",
      lhs: totalAssets,
      rhsSum: nonCurrentAssets.dec + currentAssets.dec,
      rhsRefs: [...nonCurrentAssets.refs, ...currentAssets.refs],
      rhsReady: true,
      correctiveAction: "Check current and non-current asset subtotals.",
    });
  }

  // Current + Non-Current Liabilities = Total Liabilities
  const currentLiab = pickDec(["currentLiabilities"]);
  const nonCurrentLiab = pickDec(["nonCurrentLiabilities"]);
  if (totalLiab && currentLiab && nonCurrentLiab) {
    checkEquation({
      ruleId: "FIN-BS-003",
      ruleStatus: "verified_mca",
      fieldKey: "totalLiabilities",
      label: "Total Liabilities = Non-Current Liabilities + Current Liabilities",
      lhs: totalLiab,
      rhsSum: nonCurrentLiab.dec + currentLiab.dec,
      rhsRefs: [...nonCurrentLiab.refs, ...currentLiab.refs],
      rhsReady: true,
      correctiveAction: "Check current and non-current liability subtotals.",
    });
  }

  // Share Capital + Reserves & Surplus (+ Warrants) = Total Equity
  const shareCap = pickDec(["shareCapital"], [78]);
  const reserves = pickDec(["reserves"], [79]);
  const warrants = pickDec(["warrants"], [80]);
  if (totalEquity && shareCap && reserves) {
    checkEquation({
      ruleId: "FIN-BS-004",
      ruleStatus: "verified_mca",
      fieldKey: "totalEquity",
      label: "Total Equity = Share Capital + Reserves & Surplus + Warrants",
      lhs: totalEquity,
      rhsSum: shareCap.dec + reserves.dec + (warrants?.dec ?? 0n),
      rhsRefs: [...shareCap.refs, ...reserves.refs, ...(warrants?.refs ?? [])],
      rhsReady: true,
      correctiveAction: "Verify shareholders' funds components against Balance Sheet notes.",
    });
  }

  // Share capital movement: Opening + Issued - Bought Back = Closing (Equity: 197/201/250/267, Preference: 271/275/313)
  const checkShareMove = (
    ruleId: string,
    label: string,
    openId: number,
    issuedId: number,
    boughtId: number | null,
    closeId: number,
  ) => {
    const opening = pickDec([], [openId]);
    const issued = pickDec([], [issuedId]);
    const bought = boughtId ? pickDec([], [boughtId]) : null;
    const closing = pickDec([], [closeId]);
    if (opening && issued && closing) {
      checkEquation({
        ruleId,
        ruleStatus: "verified_mca",
        fieldKey: `inventory${closeId}`,
        inventoryId: closeId,
        label,
        lhs: closing,
        rhsSum: opening.dec + issued.dec - (bought?.dec ?? 0n),
        rhsRefs: [...opening.refs, ...issued.refs, ...(bought?.refs ?? [])],
        rhsReady: true,
        tolerance: 0n,
        correctiveAction: "Verify share movement schedule against SH-7 / PAS-3 / audited notes.",
      });
    }
  };
  checkShareMove("FIN-BS-005-EQ", "Equity Closing = Opening + Issued − Bought Back", 197, 201, 250, 267);
  checkShareMove("FIN-BS-005-PF", "Preference Closing = Opening + Issued", 271, 275, null, 313);

  // Revenue from Operations + Other Income = Total Income
  const turnover = pickDec(["turnover"]);
  const otherIncome = pickDec(["otherIncome"]);
  const totalIncome = pickDec(["totalIncome"], [329]);
  if (totalIncome && turnover && otherIncome) {
    checkEquation({
      ruleId: "FIN-PL-001",
      ruleStatus: "verified_mca",
      fieldKey: "totalIncome",
      inventoryId: 329,
      label: "Total Income = Revenue from Operations + Other Income",
      lhs: totalIncome,
      rhsSum: turnover.dec + otherIncome.dec,
      rhsRefs: [...turnover.refs, ...otherIncome.refs],
      rhsReady: true,
      correctiveAction: "Reconcile Revenue from Operations and Other Income against P&L.",
    });
  }

  // PBT = Total Income - Total Expenses
  const totalExpenses = pickDec(["totalExpenses"], [343]);
  const pbt = pickDec(["profitBeforeTax"], [348]);
  if (pbt && totalIncome && totalExpenses) {
    checkEquation({
      ruleId: "FIN-PL-002",
      ruleStatus: "verified_mca",
      fieldKey: "profitBeforeTax",
      inventoryId: 348,
      label: "Profit Before Tax = Total Income − Total Expenses",
      lhs: pbt,
      rhsSum: totalIncome.dec - totalExpenses.dec,
      rhsRefs: [...totalIncome.refs, ...totalExpenses.refs],
      rhsReady: true,
      correctiveAction: "Check exceptional/extraordinary items or expense totals in P&L.",
    });
  }

  // Tax Expense = Current Tax + Deferred Tax
  const taxExpense = pickDec(["taxExpense"]);
  const currentTax = pickDec(["currentTax"], [349]);
  const deferredTax = pickDec(["deferredTax"], [350]);
  if (taxExpense && currentTax && deferredTax) {
    checkEquation({
      ruleId: "FIN-PL-003",
      ruleStatus: "verified_mca",
      fieldKey: "taxExpense",
      label: "Tax Expense = Current Tax + Deferred Tax",
      lhs: taxExpense,
      rhsSum: currentTax.dec + deferredTax.dec,
      rhsRefs: [...currentTax.refs, ...deferredTax.refs],
      rhsReady: true,
      correctiveAction: "Verify current and deferred tax schedules.",
    });
  }

  // PAT = PBT - Tax Expense (or Total Income = Total Expenses + Tax + PAT)
  const pat = pickDec(["profitAfterTax"], [355]);
  if (pat && pbt && taxExpense) {
    checkEquation({
      ruleId: "FIN-PL-004",
      ruleStatus: "verified_mca",
      fieldKey: "profitAfterTax",
      inventoryId: 355,
      label: "Profit After Tax = Profit Before Tax − Tax Expense",
      lhs: pat,
      rhsSum: pbt.dec - taxExpense.dec,
      rhsRefs: [...pbt.refs, ...taxExpense.refs],
      rhsReady: true,
      correctiveAction: "Check tax expense and prior-period adjustments in P&L.",
    });
  } else if (totalIncome && totalExpenses && taxExpense && pat) {
    checkEquation({
      ruleId: "FIN-PL-004",
      ruleStatus: "verified_mca",
      fieldKey: "profitAfterTax",
      inventoryId: 355,
      label: "Total Income = Total Expenses + Tax Expense + Profit After Tax",
      lhs: totalIncome,
      rhsSum: totalExpenses.dec + taxExpense.dec + pat.dec,
      rhsRefs: [...totalExpenses.refs, ...taxExpense.refs, ...pat.refs],
      rhsReady: true,
      correctiveAction: "Reconcile P&L income, expenses, tax, and PAT.",
    });
  }

  // Audit fees <= Auditor payments
  const auditFees = pickDec(["auditFees"], [337]);
  const auditorPayments = pickDec(["auditorPayments"]);
  if (auditFees && auditorPayments && auditFees.dec > auditorPayments.dec) {
    issues.push(
      makeIssue({
        ruleId: "FIN-PL-005",
        ruleStatus: "verified_mca",
        category: "financial",
        severity: "blocking_error",
        affectedFieldKey: "auditFees",
        inventoryId: 337,
        sourceEvidence: [...auditFees.refs, ...auditorPayments.refs],
        extractedValue: formatExactDecimal(auditFees.dec),
        expectedRelationship: "Audit Fees ≤ Total Payments to Auditors",
        actualValue: `${formatExactDecimal(auditFees.dec)} > ${formatExactDecimal(auditorPayments.dec)}`,
        difference: formatExactDecimal(auditFees.dec - auditorPayments.dec),
        reason: "Audit fees exceed total payments to auditors.",
        correctiveAction: "Check whether audit fees were double-counted or mapped incorrectly.",
      }),
    );
  }

  // Fixed asset schedule: Net Block = Gross Block - Depreciation
  const grossBlock = pickDec(["grossBlock"], [193]);
  const depBlock = pickDec(["accumulatedDepreciation"], [194]);
  const netBlock = pickDec(["netBlock"], [92]);
  if (grossBlock && depBlock && netBlock) {
    checkEquation({
      ruleId: "FIN-FA-001",
      ruleStatus: "verified_mca",
      fieldKey: "ppe",
      inventoryId: 92,
      label: "Net Block = Gross Block − Accumulated Depreciation",
      lhs: netBlock,
      rhsSum: grossBlock.dec - depBlock.dec,
      rhsRefs: [...grossBlock.refs, ...depBlock.refs],
      rhsReady: true,
      correctiveAction: "Verify fixed asset register and depreciation schedule totals.",
    });
  }

  // EPS check: requires weighted-average equity shares and attributable earnings (subject to CA confirmation)
  const eps = pickDec(["basicDilutedEPS"], [356, 380]);
  const weightedShares = pickDec(["weightedAverageShares"]);
  const attributableEarnings = pickDec(["earningsAttributable"]);
  if (eps && weightedShares && attributableEarnings && weightedShares.dec > 0n) {
    const computedEps = (attributableEarnings.dec * SCALE) / weightedShares.dec;
    const diff = absBigInt(eps.dec - computedEps);
    if (diff <= 100n) {
      passedRuleIds.push("FIN-EPS-001");
    } else {
      issues.push(
        makeIssue({
          ruleId: "FIN-EPS-001",
          ruleStatus: "pending_ca_confirmation",
          category: "financial",
          severity: diff <= EPS_ROUNDING_TOLERANCE ? "warning" : "blocking_error",
          affectedFieldKey: "basicDilutedEPS",
          inventoryId: 356,
          sourceEvidence: [...eps.refs, ...attributableEarnings.refs, ...weightedShares.refs],
          extractedValue: formatExactDecimal(eps.dec),
          expectedRelationship: "Basic EPS = Earnings Attributable to Equity Shareholders / Weighted-Average Equity Shares",
          actualValue: `${formatExactDecimal(eps.dec)} vs ${formatExactDecimal(computedEps)}`,
          difference: formatExactDecimal(eps.dec - computedEps),
          reason: "Reported EPS differs from attributable earnings / weighted-average equity shares (subject to CA confirmation).",
          correctiveAction: "Verify diluted/weighted-average share calculation and preference dividend deductions with CA.",
        }),
      );
    }
  } else {
    notExecutedRules.push({
      ruleId: "FIN-EPS-001",
      reason: "Weighted-average equity shares and/or earnings attributable to equity shareholders missing (subject to CA confirmation).",
    });
  }

  // Trial Balance reconciliation: Sum(debit) == Sum(credit)
  const tbRows = byKey.get("trialBalanceLine") ?? [];
  if (tbRows.length > 0) {
    let debitSum = 0n;
    let creditSum = 0n;
    let hasBothSides = false;
    for (const r of tbRows) {
      const dec = parseExactDecimal(r.value);
      if (dec === null) continue;
      const loc = r.sourceLocation.toLowerCase();
      const label = (r.rawValue ?? r.fieldKey).toLowerCase();
      if (/\(debit\)|debit/.test(label) || /debit/.test(loc)) {
        debitSum += dec;
        hasBothSides = true;
      } else if (/\(credit\)|credit/.test(label) || /credit/.test(loc)) {
        creditSum += dec;
        hasBothSides = true;
      }
    }
    if (hasBothSides && debitSum !== creditSum && absBigInt(debitSum - creditSum) > RUPEE_ROUNDING_TOLERANCE) {
      issues.push(
        makeIssue({
          ruleId: "FIN-TB-001",
          ruleStatus: "verified_mca",
          category: "financial",
          severity: "blocking_error",
          affectedFieldKey: "trialBalanceLine",
          sourceEvidence: tbRows.map(toEvidenceRef),
          extractedValue: formatExactDecimal(debitSum),
          expectedRelationship: "Trial Balance Total Debit = Total Credit",
          actualValue: `Debit ${formatExactDecimal(debitSum)} vs Credit ${formatExactDecimal(creditSum)}`,
          difference: formatExactDecimal(debitSum - creditSum),
          reason: "Trial Balance debits and credits do not balance.",
          correctiveAction: "Inspect Trial Balance worksheet for missing rows, hidden rows, or uncached formulas.",
        }),
      );
    }
  }

  // --- 3. Statutory & Conditional Validation Rules ---
  if (!isValidCin(expectedCin)) {
    issues.push(
      makeIssue({
        ruleId: "STAT-ID-001",
        ruleStatus: "verified_mca",
        category: "statutory",
        severity: "blocking_error",
        affectedFieldKey: "cin",
        inventoryId: 1,
        sourceEvidence: [],
        extractedValue: expectedCin,
        expectedRelationship: "Valid 21-character MCA CIN format",
        actualValue: expectedCin,
        difference: null,
        reason: "Company CIN does not match the official MCA format.",
        correctiveAction: "Correct the CIN in Company Master before proceeding.",
      }),
    );
  }

  const fyVal = pickOne(["financialYear"], [7]);
  const fyStartVal = pickOne(["financialYearStart"], [7]);
  const fyEndVal = pickOne(["financialYearEnd"], [8]);
  if (fyVal && fyVal.value !== params.financialYear) {
    issues.push(
      makeIssue({
        ruleId: "STAT-FY-001",
        ruleStatus: "verified_mca",
        category: "statutory",
        severity: "blocking_error",
        affectedFieldKey: "financialYear",
        inventoryId: 7,
        sourceEvidence: fyVal.refs,
        extractedValue: fyVal.value,
        expectedRelationship: `Filing Financial Year = ${params.financialYear}`,
        actualValue: fyVal.value,
        difference: null,
        reason: "Extracted financial year does not match selected filing year.",
        correctiveAction: "Confirm the reporting period on uploaded financial statements.",
      }),
    );
  }
  if (fyStartVal && isValidIsoDate(fyStartVal.value) && fyStartVal.value !== fyStart) {
    issues.push(
      makeIssue({
        ruleId: "STAT-FY-002",
        ruleStatus: "pending_ca_confirmation",
        category: "statutory",
        severity: "warning",
        affectedFieldKey: "financialYearStart",
        inventoryId: 7,
        sourceEvidence: fyStartVal.refs,
        extractedValue: fyStartVal.value,
        expectedRelationship: `Standard FY start = ${fyStart} (unless first/extended period)`,
        actualValue: fyStartVal.value,
        difference: null,
        reason: "Financial year start date differs from standard April 1 start.",
        correctiveAction: "Confirm with CA whether this is a newly incorporated or extended period.",
      }),
    );
  }
  if (fyEndVal && isValidIsoDate(fyEndVal.value) && fyEndVal.value !== fyEnd) {
    issues.push(
      makeIssue({
        ruleId: "STAT-FY-003",
        ruleStatus: "pending_ca_confirmation",
        category: "statutory",
        severity: "warning",
        affectedFieldKey: "financialYearEnd",
        inventoryId: 8,
        sourceEvidence: fyEndVal.refs,
        extractedValue: fyEndVal.value,
        expectedRelationship: `Standard FY end = ${fyEnd}`,
        actualValue: fyEndVal.value,
        difference: null,
        reason: "Financial year end date differs from standard March 31 end.",
        correctiveAction: "Confirm reporting period end date with CA.",
      }),
    );
  }

  // Director DIN validation
  // The declaration identifies the filing signatory. Generic DINs in the
  // financial statements and Board report may identify different directors.
  const reviewedDin = currentCandidates.find((c) =>
    c.fieldKey === "directorDin" && c.method === "manual" && c.reviewStatus === "edited",
  );
  const din = reviewedDin
    ? { value: reviewedDin.value!.trim(), refs: [toEvidenceRef(reviewedDin)] }
    : byInv.has(407) ? pickOne([], [407]) : pickOne(["directorDin"]);
  if (!din) {
    issues.push(
      makeIssue({
        ruleId: "STAT-DIR-001",
        ruleStatus: "verified_mca",
        category: "statutory",
        severity: "missing_mandatory",
        affectedFieldKey: "directorDin",
        inventoryId: 407,
        sourceEvidence: [],
        extractedValue: null,
        expectedRelationship: "8-digit signatory Director DIN required",
        actualValue: null,
        difference: null,
        reason: "Signing Director DIN is missing.",
        correctiveAction: "Provide or verify the signing director DIN from Board resolution / Company Master.",
      }),
    );
  } else if (!isValidDin(din.value)) {
    issues.push(
      makeIssue({
        ruleId: "STAT-DIR-002",
        ruleStatus: "verified_mca",
        category: "statutory",
        severity: "blocking_error",
        affectedFieldKey: "directorDin",
        inventoryId: 407,
        sourceEvidence: din.refs,
        extractedValue: din.value,
        expectedRelationship: "DIN must be exactly 8 digits",
        actualValue: din.value,
        difference: null,
        reason: "Invalid Director DIN format.",
        correctiveAction: "Verify the 8-digit DIN against MCA master / DIR-2.",
      }),
    );
  }

  // Auditor details
  const auditorName = pickOne(["auditorName"], [48]);
  if (!auditorName) {
    issues.push(
      makeIssue({
        ruleId: "STAT-AUD-001",
        ruleStatus: "verified_mca",
        category: "statutory",
        severity: "missing_mandatory",
        affectedFieldKey: "auditorName",
        inventoryId: 48,
        sourceEvidence: [],
        extractedValue: null,
        expectedRelationship: "Statutory auditor name required",
        actualValue: null,
        difference: null,
        reason: "Auditor name is missing.",
        correctiveAction: "Extract from Independent Auditor's Report or ADT-1 / Company Master.",
      }),
    );
  }

  // Separate Board Meeting validation (STAT-BM-*)
  const meetingCount = pickOne(["boardMeetingCount"], [475]);
  const meetingDates = pickOne(["boardMeetingDates"]);
  if (meetingCount && !meetingDates) {
    issues.push(
      makeIssue({
        ruleId: "STAT-BM-001",
        ruleStatus: "verified_mca",
        category: "conditional",
        severity: "conditional_required",
        affectedFieldKey: "boardMeetingDates",
        sourceEvidence: meetingCount.refs,
        extractedValue: meetingCount.value,
        expectedRelationship: "Individual Board meeting dates required when count is reported",
        actualValue: null,
        difference: null,
        reason: "Board meeting count is present but meeting dates are missing.",
        correctiveAction: "Extract or enter each Board meeting date within the financial year.",
      }),
    );
  } else if (meetingCount && meetingDates) {
    const dates = meetingDates.value.split(",").map((d) => d.trim()).filter(Boolean);
    const outOfRange = dates.filter((d) => isValidIsoDate(d) && (d < fyStart || d > fyEnd));
    if (dates.length !== Number(meetingCount.value) || new Set(dates).size !== dates.length || outOfRange.length > 0) {
      issues.push(
        makeIssue({
          ruleId: "STAT-BM-002",
          ruleStatus: "verified_mca",
          category: "statutory",
          severity: "blocking_error",
          affectedFieldKey: "boardMeetingDates",
          sourceEvidence: [...meetingCount.refs, ...meetingDates.refs],
          extractedValue: meetingDates.value,
          expectedRelationship: `Unique Board meeting dates within ${fyStart} to ${fyEnd} matching count (${meetingCount.value})`,
          actualValue: `${dates.length} dates (out of range: ${outOfRange.length})`,
          difference: String(dates.length - Number(meetingCount.value)),
          reason: "Board meeting dates do not match the reported count or fall outside the financial year.",
          correctiveAction: "Verify Board meeting dates and attendance table in Board's Report.",
        }),
      );
    } else {
      passedRuleIds.push("STAT-BM-002");
    }
  } else {
    notExecutedRules.push({
      ruleId: "STAT-BM-002",
      reason: "Board meeting count and/or dates not yet available.",
    });
  }

  // Separate AGM validation (STAT-AGM-*)
  const agmHeld = pickOne(["agmHeld"], [31]);
  const agmDate = pickOne(["agmDate"], [32]);
  const agmDueDate = pickOne(["agmDueDate"], [33]);
  const agmExtension = pickOne(["agmExtensionGranted"], [34]);
  if (agmHeld && /^yes$/i.test(agmHeld.value) && !agmDate) {
    issues.push(
      makeIssue({
        ruleId: "STAT-AGM-001",
        ruleStatus: "verified_mca",
        category: "conditional",
        severity: "conditional_required",
        affectedFieldKey: "agmDate",
        inventoryId: 32,
        sourceEvidence: agmHeld.refs,
        extractedValue: agmHeld.value,
        expectedRelationship: "AGM Date is required when AGM Held = Yes",
        actualValue: null,
        difference: null,
        reason: "AGM is marked as held, but AGM date is missing.",
        correctiveAction: "Extract or enter the actual AGM date from AGM notice/minutes.",
      }),
    );
  } else if (agmDate && agmDueDate && isValidIsoDate(agmDate.value) && isValidIsoDate(agmDueDate.value)) {
    if (agmDate.value > agmDueDate.value && !(agmExtension && /^yes$/i.test(agmExtension.value))) {
      issues.push(
        makeIssue({
          ruleId: "STAT-AGM-002",
          ruleStatus: "pending_ca_confirmation",
          category: "statutory",
          severity: "warning",
          affectedFieldKey: "agmDate",
          inventoryId: 32,
          sourceEvidence: [...agmDate.refs, ...agmDueDate.refs],
          extractedValue: agmDate.value,
          expectedRelationship: `AGM Date ≤ Due Date (${agmDueDate.value}) unless extension granted`,
          actualValue: `${agmDate.value} > ${agmDueDate.value}`,
          difference: null,
          reason: "AGM date is after due date without confirmed ROC extension.",
          correctiveAction: "Verify AGM extension approval order or confirm due date with CA.",
        }),
      );
    } else {
      passedRuleIds.push("STAT-AGM-002");
    }
  } else {
    notExecutedRules.push({
      ruleId: "STAT-AGM-002",
      reason: "AGM date and/or due date not yet available.",
    });
  }

  // Mandatory statutory disclosures
  for (const [key, invId, label] of [
    ["auditorOpinion", 414, "Auditor opinion"],
    ["employeeDisclosure", 551, "Employee disclosure"],
    ["serviceCode", 393, "Highest-turnover product or service code (ITC/NPCS)"],
  ] as const) {
    if (!pickOne([key], invId ? [invId] : [])) {
      issues.push(
        makeIssue({
          ruleId: `STAT-DISC-${key.toUpperCase()}`,
          ruleStatus: "verified_mca",
          category: "statutory",
          severity: "missing_mandatory",
          affectedFieldKey: key,
          inventoryId: invId,
          sourceEvidence: [],
          extractedValue: null,
          expectedRelationship: `${label} is required for AOC-4 preparation`,
          actualValue: null,
          difference: null,
          reason: `Mandatory disclosure "${label}" is missing.`,
          correctiveAction: `Upload the supporting report or enter "${label}" manually with source reference.`,
        }),
      );
    }
  }

  // Conditional Yes/No dependencies (explicitly marked pending_ca_confirmation where MCA rules vary)
  const checkConditional = (
    ruleId: string,
    triggerKey: string,
    triggerInv: number | undefined,
    isActive: (v: string) => boolean,
    requirement: string,
    action: string,
  ) => {
    const val = pickOne([triggerKey], triggerInv ? [triggerInv] : []);
    if (!val) {
      issues.push(
        makeIssue({
          ruleId,
          ruleStatus: "pending_ca_confirmation",
          category: "conditional",
          severity: "info",
          affectedFieldKey: triggerKey,
          inventoryId: triggerInv,
          sourceEvidence: [],
          extractedValue: null,
          expectedRelationship: `Confirm applicability (${requirement}) — never assume No/None`,
          actualValue: null,
          difference: null,
          reason: `Conditional question "${triggerKey}" is unanswered; not assumed to be No or Not Applicable.`,
          correctiveAction: `Confirm Yes/No status for "${triggerKey}" with CA.`,
        }),
      );
      return;
    }
    if (isActive(val.value)) {
      issues.push(
        makeIssue({
          ruleId,
          ruleStatus: "pending_ca_confirmation",
          category: "conditional",
          severity: "conditional_required",
          affectedFieldKey: triggerKey,
          inventoryId: triggerInv,
          sourceEvidence: val.refs,
          extractedValue: val.value,
          expectedRelationship: requirement,
          actualValue: val.value,
          difference: null,
          reason: `Conditional requirement triggered by ${triggerKey} = "${val.value}".`,
          correctiveAction: action,
        }),
      );
    }
  };

  checkConditional(
    "STAT-COND-CONSOL",
    "consolidatedRequired",
    61,
    (v) => /^yes$/i.test(v),
    "Consolidated financial statements attachment required (AOC-4 CFS)",
    "Attach audited Consolidated Financial Statements and verify subsidiary details.",
  );
  checkConditional(
    "STAT-COND-RPT",
    "relatedPartyTransactions",
    397,
    (v) => /^yes$/i.test(v),
    "Form AOC-2 attachment required when related party transactions apply",
    "Attach signed Form AOC-2 and verify related party disclosure amounts.",
  );
  checkConditional(
    "STAT-COND-CSR",
    "csrApplicability",
    400,
    (v) => !/^(none|no|not applicable|n\/a)$/i.test(v.trim()),
    "CSR applicability disclosures and annexure required",
    "Confirm CSR threshold applicability and attach CSR report if required.",
  );
  checkConditional(
    "STAT-COND-AGMEXT",
    "agmExtensionGranted",
    34,
    (v) => /^yes$/i.test(v),
    "ROC AGM extension approval order required",
    "Attach the ROC order granting AGM extension.",
  );

  // Document hygiene checks
  for (const doc of params.documents ?? []) {
    if (doc.processingStatus === "failed") {
      issues.push(
        makeIssue({
          ruleId: "STAT-DOC-FAILED",
          ruleStatus: "verified_mca",
          category: "document",
          severity: "blocking_error",
          affectedFieldKey: "documents",
          sourceEvidence: [{ documentId: doc.id, location: doc.fileType, value: doc.processingStatus, method: "pipeline" }],
          extractedValue: doc.processingStatus,
          expectedRelationship: "All active documents must complete processing",
          actualValue: doc.processingStatus,
          difference: null,
          reason: `Document (${doc.fileType}) failed processing and must be resolved or removed.`,
          correctiveAction: "Inspect the processing error, fix the file/company mismatch, or archive the failed upload.",
        }),
      );
    } else if (doc.scanStatus !== "clean") {
      issues.push(
        makeIssue({
          ruleId: "STAT-DOC-SCAN",
          ruleStatus: "verified_mca",
          category: "document",
          severity: "warning",
          affectedFieldKey: "documents",
          sourceEvidence: [{ documentId: doc.id, location: doc.fileType, value: doc.scanStatus, method: "malware_scan" }],
          extractedValue: doc.scanStatus,
          expectedRelationship: "Clean malware scan before final approval",
          actualValue: doc.scanStatus,
          difference: null,
          reason: `Document malware scan status is "${doc.scanStatus}" (not verified clean).`,
          correctiveAction: "Ensure ClamAV or an approved malware scanner verifies the document.",
        }),
      );
    }
  }

  // Severity tally
  const severityCounts: Record<ValidationSeverity, number> = {
    blocking_error: 0,
    warning: 0,
    info: 0,
    missing_mandatory: 0,
    conditional_required: 0,
    conflict: 0,
  };
  for (const issue of issues) {
    severityCounts[issue.severity] += 1;
  }

  const approvalBlocked =
    severityCounts.blocking_error > 0 ||
    severityCounts.missing_mandatory > 0 ||
    severityCounts.conflict > 0 ||
    severityCounts.conditional_required > 0;

  return {
    companyId: params.companyId,
    companyCin: expectedCin,
    financialYear: params.financialYear,
    formType: "AOC-4",
    formVersion: VALIDATION_FORM_VERSION,
    ruleVersion: VALIDATION_RULE_VERSION,
    approvalBlocked,
    severityCounts,
    issueCount: issues.length,
    issues,
    checksSummary: {
      passedRuleIds: [...new Set(passedRuleIds)],
      notExecutedRules,
    },
    pendingTracking: {
      missingPublicDepositIds: [158, 159, 160, 161, 164].filter((id) => !byInv.has(id)),
      missingOpeningPaidUpIds: [199, 273].filter((id) => !byInv.has(id)),
      missingDirectorsKmpChangeIds: [534].filter((id) => !byInv.has(id)),
      hasAuditorFrnConflict: xdoc.issues.some((i) => i.type === "auditor_frn_conflict"),
      ocrNumericErrorCount: xdoc.issues.filter((i) => i.type === "ocr_numeric_error").length,
    },
    aiNotice:
      "All financial calculations and statutory checks are deterministic. AI may only explain issues and never overrides validation outcomes.",
  };
}
