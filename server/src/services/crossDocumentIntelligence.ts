import { applyReviewedValues, type MappingCandidateInput } from "./aocMappingEngine.js";

/**
 * Cross-Document Intelligence Engine.
 * Deterministically inspects all extracted evidence for a single (company, financialYear)
 * BEFORE final AOC-4 filing approval.
 * Never silently resolves conflicts or modifies extracted amounts.
 */

export type CrossDocIssueType =
  | "duplicate_information"
  | "conflicting_amounts"
  | "cin_mismatch"
  | "wrong_financial_year"
  | "cy_py_confusion"
  | "unit_conversion_mismatch"
  | "balance_sheet_imbalance"
  | "eps_discrepancy"
  | "auditor_frn_conflict"
  | "ocr_numeric_error";

export interface CrossDocIssue {
  type: CrossDocIssueType;
  severity: "error" | "warning" | "info";
  fieldKey: string;
  inventoryId?: number | null;
  message: string;
  evidenceRefs: Array<{
    documentId?: string | null;
    location: string;
    value: string | null;
    method: string;
    financialPeriod?: string | null;
    unit?: string | null;
  }>;
}

export interface CrossDocReport {
  companyCin: string;
  financialYear: string;
  checkedCandidates: number;
  issueCount: number;
  blockingErrorCount: number;
  issues: CrossDocIssue[];
}

const UNIT_FACTOR: Record<string, number> = {
  inr: 1,
  rs: 1,
  rupees: 1,
  hundreds: 100,
  thousands: 1000,
  lakhs: 100000,
  crores: 10000000,
};

const IDENTIFIER_KEYS = new Set([
  "cin",
  "directorDin",
  "din",
  "auditorFrn",
  "membershipNumber",
  "serviceCode",
  "adt1Srn",
  "pan",
  "companyEmail",
]);

function parseAmount(value: string | null, unit?: string | null): number | null {
  if (!value) return null;
  let text = value.trim().replace(/^(?:INR|Rs\.?|₹)\s*/i, "").replace(/,/g, "");
  let neg = false;
  if (text.startsWith("(") && text.endsWith(")")) {
    neg = true;
    text = text.slice(1, -1).trim();
  }
  text = text.replace(/^−/, "-");
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return null;
  const mult = UNIT_FACTOR[(unit ?? "inr").toLowerCase()] ?? 1;
  const num = Number(text) * (neg ? -1 : 1) * mult;
  return Number.isFinite(num) ? num : null;
}

function toRef(c: MappingCandidateInput) {
  return {
    documentId: c.sourceDocumentId,
    location: c.sourceLocation,
    value: c.value,
    method: c.method,
    financialPeriod: c.financialPeriod,
    unit: c.unit,
  };
}

function isOcr(c: MappingCandidateInput): boolean {
  return c.origin === "ocr" || /tesseract|ocr/i.test(c.method);
}

export function runCrossDocumentIntelligence(params: {
  companyCin: string;
  financialYear: string;
  candidates: MappingCandidateInput[];
  values?: Record<string, string>;
}): CrossDocReport {
  const issues: CrossDocIssue[] = [];
  const expectedCin = params.companyCin.trim().toUpperCase();

  const effective = applyReviewedValues(params.candidates, params.values ?? {}, params.financialYear);

  // 1. CIN mismatches across any uploaded document. A reviewed CIN is checked too, but never hides one.
  for (const c of new Set([...params.candidates, ...effective])) {
    if (c.fieldKey === "cin" && c.value && c.value.trim().toUpperCase() !== expectedCin) {
      issues.push({
        type: "cin_mismatch",
        severity: "error",
        fieldKey: "cin",
        inventoryId: 1,
        message: `Document CIN "${c.value}" does not match selected company CIN "${expectedCin}".`,
        evidenceRefs: [toRef(c)],
      });
    }
  }

  // 2. Wrong financial year & CY/PY confusion
  const prevStart = Number(params.financialYear.slice(0, 4)) - 1;
  const prevFy = `${prevStart}-${String(prevStart + 1).slice(-2)}`;
  for (const c of params.candidates) {
    if (!c.financialPeriod) continue;
    if (c.financialPeriod === prevFy) {
      issues.push({
        type: "cy_py_confusion",
        severity: "warning",
        fieldKey: c.fieldKey,
        inventoryId: c.inventoryId,
        message: `Candidate at ${c.sourceLocation} belongs to prior financial year ${prevFy}, excluded from ${params.financialYear}.`,
        evidenceRefs: [toRef(c)],
      });
    } else if (c.financialPeriod !== params.financialYear) {
      issues.push({
        type: "wrong_financial_year",
        severity: "error",
        fieldKey: c.fieldKey,
        inventoryId: c.inventoryId,
        message: `Candidate financial year ${c.financialPeriod} does not match filing year ${params.financialYear}.`,
        evidenceRefs: [toRef(c)],
      });
    }
  }

  // Group current-year candidates by canonical key (inventoryId if known, else fieldKey)
  const current = effective.filter(
    (c) =>
      c.reviewStatus !== "rejected" &&
      c.value !== null &&
      c.value.trim() !== "" &&
      (!c.financialPeriod || c.financialPeriod === params.financialYear),
  );
  const groups = new Map<string, MappingCandidateInput[]>();
  for (const c of current) {
    const gk = c.inventoryId ? `id:${c.inventoryId}` : `key:${c.fieldKey}`;
    const list = groups.get(gk) ?? [];
    list.push(c);
    groups.set(gk, list);
  }

  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const head = list[0];

    // 3. Duplicate information detection (same document + same value + same location)
    const seen = new Set<string>();
    const dupes: MappingCandidateInput[] = [];
    for (const c of list) {
      const sig = `${c.sourceDocumentId ?? ""}|${c.sourceLocation}|${c.value}`;
      if (seen.has(sig)) dupes.push(c);
      seen.add(sig);
    }
    if (dupes.length > 0) {
      issues.push({
        type: "duplicate_information",
        severity: "info",
        fieldKey: head.fieldKey,
        inventoryId: head.inventoryId,
        message: `${dupes.length} duplicate candidate(s) detected for ${head.fieldKey}.`,
        evidenceRefs: dupes.map(toRef),
      });
    }

    // 4. Auditor FRN / Membership conflict
    if (head.inventoryId === 47 || head.inventoryId === 58 || head.fieldKey === "auditorFrn" || head.fieldKey === "membershipNumber") {
      const norms = new Set(list.map((c) => (c.value ?? "").replace(/[.\s-]+/g, "").toUpperCase()));
      if (norms.size > 1) {
        issues.push({
          type: "auditor_frn_conflict",
          severity: "error",
          fieldKey: head.fieldKey,
          inventoryId: head.fieldKey === "membershipNumber" ? 58 : 47,
          message: "Conflicting auditor FRN/membership numbers across documents; verify against ADT-1.",
          evidenceRefs: list.map(toRef),
        });
      }
      continue;
    }

    // 4b. Multiple director DINs are normal on a multi-director board — never treat as numeric conflict.
    if (head.fieldKey === "directorDin" || head.fieldKey === "din") {
      const dins = [...new Set(list.map((c) => (c.value ?? "").trim()).filter(Boolean))];
      if (dins.length > 1) {
        issues.push({
          type: "duplicate_information",
          severity: "info",
          fieldKey: head.fieldKey,
          inventoryId: head.inventoryId,
          message: `Multiple director DINs found (${dins.join(", ")}); verify which director is the signing authority.`,
          evidenceRefs: list.map(toRef),
        });
      }
      continue;
    }

    if (IDENTIFIER_KEYS.has(head.fieldKey)) {
      continue;
    }

    // 5. Numeric reconciliation: unit conversion mismatch, OCR numeric error, EPS discrepancy, amount conflict
    const parsed = list.map((c) => ({ c, num: parseAmount(c.value, c.unit) }));
    const numeric = parsed.filter((p): p is { c: MappingCandidateInput; num: number } => p.num !== null);
    if (numeric.length >= 2) {
      const distinctNums = [...new Set(numeric.map((p) => Number(p.num.toFixed(2))))];
      if (distinctNums.length > 1) {
        // Check unit scale mismatch (factor of 100, 1000, 100000, or 10000000)
        const minAbs = Math.min(...distinctNums.map(Math.abs).filter((n) => n > 0));
        const maxAbs = Math.max(...distinctNums.map(Math.abs));
        const ratio = minAbs > 0 ? maxAbs / minAbs : 0;
        const isScaleMismatch = [100, 1000, 100000, 10000000].some(
          (scale) => Math.abs(ratio - scale) / scale < 0.01,
        );

        const ocrRows = numeric.filter((p) => isOcr(p.c));
        const nonOcrRows = numeric.filter((p) => !isOcr(p.c) && p.c.origin !== "ai_suggestion");

        if (isScaleMismatch) {
          issues.push({
            type: "unit_conversion_mismatch",
            severity: "error",
            fieldKey: head.fieldKey,
            inventoryId: head.inventoryId,
            message: `Suspected unit conversion mismatch (ratio ~${Math.round(ratio)}x) across sources for ${head.fieldKey}.`,
            evidenceRefs: list.map(toRef),
          });
        } else if (ocrRows.length > 0 && nonOcrRows.length > 0) {
          const ocrDiffers = ocrRows.some(
            (o) => !nonOcrRows.some((r) => Math.abs(o.num - r.num) <= 0.01),
          );
          if (ocrDiffers) {
            issues.push({
              type: "ocr_numeric_error",
              severity: "warning",
              fieldKey: head.fieldKey,
              inventoryId: head.inventoryId,
              message: `OCR numeric value disagrees with native/structured source for ${head.fieldKey}; verify against original scan.`,
              evidenceRefs: list.map(toRef),
            });
          }
        } else if ([356, 357, 358, 359, 380, 381].includes(head.inventoryId ?? -1)) {
          issues.push({
            type: "eps_discrepancy",
            severity: "warning",
            fieldKey: head.fieldKey,
            inventoryId: head.inventoryId,
            message: `EPS discrepancy across sources (values: ${distinctNums.join(", ")}); verify basic vs diluted and rounding.`,
            evidenceRefs: list.map(toRef),
          });
        } else {
          issues.push({
            type: "conflicting_amounts",
            severity: "error",
            fieldKey: head.fieldKey,
            inventoryId: head.inventoryId,
            message: `Conflicting numeric amounts (${distinctNums.join(" vs ")}) for ${head.fieldKey}; human review required.`,
            evidenceRefs: list.map(toRef),
          });
        }
      }
    }
  }

  // 6. Balance Sheet equation check: Total Assets == Total Equity + Total Liabilities (tolerance ₹1 rounding)
  const pickUniqueNum = (keys: string[], ids: number[]) => {
    const matches = current.filter(
      (c) => keys.includes(c.fieldKey) || (c.inventoryId ? ids.includes(c.inventoryId) : false),
    );
    const nums = [...new Set(matches.map((c) => parseAmount(c.value, c.unit)).filter((n): n is number => n !== null))];
    return nums.length === 1 ? { value: nums[0], refs: matches } : null;
  };
  const assets = pickUniqueNum(["totalAssets"], [106]);
  const equity = pickUniqueNum(["totalEquity"], [78]);
  const liab = pickUniqueNum(["totalLiabilities"], []);
  const combined = pickUniqueNum(["combinedTotal"], [91]);

  if (assets && combined && Math.abs(assets.value - combined.value) > 1) {
    issues.push({
      type: "balance_sheet_imbalance",
      severity: "error",
      fieldKey: "totalAssets",
      inventoryId: 106,
      message: `Balance Sheet imbalance: Total Assets (${assets.value}) ≠ Total Equity & Liabilities (${combined.value}), diff = ${(assets.value - combined.value).toFixed(2)}.`,
      evidenceRefs: [...assets.refs, ...combined.refs].map(toRef),
    });
  } else if (assets && equity && liab && Math.abs(assets.value - (equity.value + liab.value)) > 1) {
    issues.push({
      type: "balance_sheet_imbalance",
      severity: "error",
      fieldKey: "totalAssets",
      inventoryId: 106,
      message: `Balance Sheet imbalance: Total Assets (${assets.value}) ≠ Equity (${equity.value}) + Liabilities (${liab.value}).`,
      evidenceRefs: [...assets.refs, ...equity.refs, ...liab.refs].map(toRef),
    });
  }

  return {
    companyCin: expectedCin,
    financialYear: params.financialYear,
    checkedCandidates: params.candidates.length,
    issueCount: issues.length,
    blockingErrorCount: issues.filter((i) => i.severity === "error").length,
    issues,
  };
}
