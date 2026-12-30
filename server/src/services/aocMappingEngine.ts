import {
  INVENTORY_ID_TO_KEY,
  classifyPopulationMethod,
  loadAocInventory,
  loadAocSourceRegistry,
  type PopulationMethod,
} from "./aocCoverage.js";

/**
 * Phase 5 — Versioned 564-Field Mapping Engine & Cross-Document Reconciliation.
 * - Deterministic, evidence-backed mapping for AOC-4 (v3-2025.07).
 * - Never fabricates missing values or coerces blank/missing to zero/No/N/A.
 * - Never silently resolves cross-document conflicts by picking higher AI confidence.
 * - Explicitly flags OCR numerical mismatches against native PDF / Excel / Word sources.
 * - Blocks prior-year financial candidates from leaking into current-year slots.
 */

export const AOC4_FORM_VERSION = "v3-2025.07";

export type Phase5FieldStatus =
  | "awaiting_extraction"
  | "extracted"
  | "company_master"
  | "calculated"
  | "missing_information"
  | "conflicting_information"
  | "requires_manual_input"
  | "requires_portal_lookup"
  | "not_applicable_confirmed"
  | "awaiting_review"
  | "approved";

export type FieldDataType =
  | "currency"
  | "integer"
  | "decimal"
  | "date"
  | "identifier"
  | "boolean"
  | "text"
  | "attachment";

export type PeriodRequirement =
  | "current_fy"
  | "previous_fy"
  | "as_at_date"
  | "standing_master";

export type McaControlType =
  | "text"
  | "number"
  | "date"
  | "select"
  | "radio"
  | "file"
  | "readonly";

export interface VersionedFieldDefinition {
  id: number;
  section: string;
  label: string;
  formVersion: string;
  populationMethod: PopulationMethod;
  dataType: FieldDataType;
  expectedSources: string[];
  extractionStrategy:
    | "deterministic"
    | "master_lookup"
    | "calculated"
    | "conditional"
    | "portal_lookup"
    | "manual"
    | "attachment";
  periodRequirement: PeriodRequirement;
  unitRequirement: "inr" | "percent" | "shares" | "none";
  mandatory: boolean;
  conditional: boolean;
  controlType: McaControlType;
  manualInputRequired: boolean;
  routeNote: string | null;
}

export interface MappingCandidateInput {
  id?: string;
  inventoryId?: number | null;
  fieldKey: string;
  value: string | null;
  rawValue?: string | null;
  sourceDocumentId?: string | null;
  sourceLocation: string;
  sourcePage?: number | null;
  method: string;
  financialPeriod?: string | null;
  unit?: string | null;
  confidence?: number | null;
  origin?: "deterministic" | "ocr" | "word" | "statement" | "ai_suggestion" | "master" | "manual";
  warning?: string | null;
  reviewStatus?: "pending" | "approved" | "edited" | "rejected";
}

export interface ReconciledFieldResult {
  definition: VersionedFieldDefinition;
  status: Phase5FieldStatus;
  selectedValue: string | null;
  candidates: MappingCandidateInput[];
  rejectedPriorYearCount: number;
  hasConflict: boolean;
  ocrNumericAnomaly: boolean;
  ocrReviewRequired: boolean;
  warnings: string[];
}

export interface MappingSnapshot {
  formType: "AOC-4";
  formVersion: string;
  financialYear: string;
  totalFields: number;
  statusCounts: Record<Phase5FieldStatus, number>;
  methodCounts: Record<PopulationMethod, number>;
  conflictCount: number;
  ocrAnomalyCount: number;
  priorYearRejectedCount: number;
  fields: ReconciledFieldResult[];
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

function inferDataType(label: string, method: PopulationMethod): FieldDataType {
  if (method === "attachment_or_declaration") return "attachment";
  const l = label.toLowerCase();
  if (/\b(date|due date|approval date|agm date|end|start)\b/.test(l)) return "date";
  if (/\b(cin|din|pan|frn|srn|membership|email|service code)\b/.test(l)) return "identifier";
  if (/\b(percent|%|ratio|eps)\b/.test(l)) return "decimal";
  if (/\b(count|number of|no\. of|shares outstanding|employees|meeting)\b/.test(l) && !/inr|rs\./.test(l)) {
    return "integer";
  }
  if (/\b(inr|amount|total|assets|liabilities|equity|income|turnover|expense|profit|tax|capital|fee|cost|reserves|borrowings|receivables|payables|inventories|cash|dividend|deposit|remuneration|nominal|paid up)\b/.test(l)) {
    return "currency";
  }
  if (/\b(whether|required|held|applicable|extension|adopted|yes\/no|complied)\b/.test(l)) return "boolean";
  return "text";
}

function inferPeriodRequirement(label: string, section: string): PeriodRequirement {
  const l = label.toLowerCase();
  if (/previous|prior|preceding/.test(l)) return "previous_fy";
  if (/as at|as on|year end|opening|closing/.test(l)) return "as_at_date";
  if (/01 ·|02 ·|03 ·/.test(section) && /cin|company name|registered office|email|incorporation/.test(l)) {
    return "standing_master";
  }
  return "current_fy";
}

function inferControlType(dataType: FieldDataType, method: PopulationMethod): McaControlType {
  if (method === "mca_portal_lookup") return "readonly";
  switch (dataType) {
    case "attachment":
      return "file";
    case "date":
      return "date";
    case "currency":
    case "integer":
    case "decimal":
      return "number";
    case "boolean":
      return "radio";
    default:
      return "text";
  }
}

let cachedDefinitions: VersionedFieldDefinition[] | null = null;

export function getVersionedFieldDefinitions(): VersionedFieldDefinition[] {
  if (cachedDefinitions) return cachedDefinitions;

  const inventory = loadAocInventory();
  const registry = loadAocSourceRegistry();
  const regById = new Map(registry.map((r) => [r.id, r]));

  cachedDefinitions = inventory.map((item) => {
    const reg = regById.get(item.id);
    if (!reg) {
      throw new Error(`Missing source registry entry for AOC-4 inventory ID ${item.id}`);
    }
    const populationMethod = classifyPopulationMethod(item, reg);
    const dataType = inferDataType(item.field, populationMethod);
    const isConditional = populationMethod === "conditional_field";
    const expectedSources = reg.expectedSource ? [reg.expectedSource] : [];
    const strategyMap: Record<PopulationMethod, VersionedFieldDefinition["extractionStrategy"]> = {
      document_extraction: "deterministic",
      company_master: "master_lookup",
      rule_based_calculation: "calculated",
      conditional_field: "conditional",
      mca_portal_lookup: "portal_lookup",
      manual_ca_input: "manual",
      attachment_or_declaration: "attachment",
    };

    return {
      id: item.id,
      section: item.section,
      label: item.field,
      formVersion: AOC4_FORM_VERSION,
      populationMethod,
      dataType,
      expectedSources,
      extractionStrategy: strategyMap[populationMethod],
      periodRequirement: inferPeriodRequirement(item.field, item.section),
      unitRequirement:
        dataType === "currency"
          ? "inr"
          : /%|percent/.test(item.field.toLowerCase())
            ? "percent"
            : /shares/.test(item.field.toLowerCase()) && dataType === "integer"
              ? "shares"
              : "none",
      mandatory: !isConditional && populationMethod !== "manual_ca_input",
      conditional: isConditional,
      controlType: inferControlType(dataType, populationMethod),
      manualInputRequired: populationMethod === "manual_ca_input",
      routeNote: reg.verification || null,
    };
  });

  return cachedDefinitions;
}

function isOcrMethod(c: MappingCandidateInput): boolean {
  return c.origin === "ocr" || /tesseract|ocr/i.test(c.method);
}

function normalizeComparable(
  raw: string,
  dataType: FieldDataType,
  unit?: string | null,
): string {
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (dataType === "currency" || dataType === "decimal" || dataType === "integer") {
    let text = cleaned.replace(/^(?:INR|Rs\.?|₹)\s*/i, "").replace(/,/g, "");
    let neg = false;
    if (text.startsWith("(") && text.endsWith(")")) {
      neg = true;
      text = text.slice(1, -1).trim();
    }
    text = text.replace(/^−/, "-");
    if (/^-?\d+(?:\.\d+)?$/.test(text)) {
      const factor = UNIT_FACTOR[(unit ?? "inr").toLowerCase()] ?? 1;
      const num = Number(text) * (neg ? -1 : 1) * factor;
      if (Number.isFinite(num)) {
        return Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/\.?0+$/, "");
      }
    }
  }
  if (dataType === "identifier") {
    return cleaned.replace(/[.\s-]+/g, "").toUpperCase();
  }
  if (dataType === "date") {
    const dmy = cleaned.match(/^(\d{2})[/.-](\d{2})[/.-](\d{4})$/);
    if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  }
  return cleaned.toLowerCase();
}

function createEmptyStatusCounts(): Record<Phase5FieldStatus, number> {
  return {
    awaiting_extraction: 0,
    extracted: 0,
    company_master: 0,
    calculated: 0,
    missing_information: 0,
    conflicting_information: 0,
    requires_manual_input: 0,
    requires_portal_lookup: 0,
    not_applicable_confirmed: 0,
    awaiting_review: 0,
    approved: 0,
  };
}

function createEmptyMethodCounts(): Record<PopulationMethod, number> {
  return {
    document_extraction: 0,
    company_master: 0,
    rule_based_calculation: 0,
    conditional_field: 0,
    mca_portal_lookup: 0,
    manual_ca_input: 0,
    attachment_or_declaration: 0,
  };
}

const REVIEWED_LOCATION = "Reviewed value";

/**
 * Replace current-year extractions with the reviewer's value, one entry per inventory field.
 * `values` is ordered oldest review first; the latest wins when two keys address one field.
 */
export function applyReviewedValues(
  candidates: MappingCandidateInput[],
  values: Record<string, string>,
  financialYear: string,
): MappingCandidateInput[] {
  let result = candidates;
  for (const [key, value] of Object.entries(values)) {
    const direct = /^inventory(\d+)$/.exec(key);
    let ids = direct
      ? [Number(direct[1])]
      : Object.keys(INVENTORY_ID_TO_KEY).map(Number).filter((id) => INVENTORY_ID_TO_KEY[id] === key);
    if (!ids.length) {
      ids = [...new Set(candidates.flatMap((c) => (c.fieldKey === key && c.inventoryId ? [c.inventoryId] : [])))];
      // One extraction key covering unrelated fields does not say which field was reviewed.
      if (ids.length > 1) continue;
    }
    result = result.filter(
      (c) =>
        (c.financialPeriod && c.financialPeriod !== financialYear) ||
        !(c.inventoryId ? ids.includes(c.inventoryId) : c.fieldKey === key),
    );
    for (const inventoryId of ids.length ? ids : [null]) {
      result = [...result, {
        inventoryId, fieldKey: key, value, sourceLocation: REVIEWED_LOCATION, method: "manual",
        financialPeriod: financialYear, origin: "manual", reviewStatus: "edited",
      }];
    }
  }
  return result;
}

/**
 * Reconcile extracted candidates against all 564 versioned AOC-4 definitions.
 * Enforces strict FY isolation, preserves conflicts, and flags OCR numeric mismatches.
 */
export function buildFieldMappingSnapshot(params: {
  financialYear: string;
  candidates: MappingCandidateInput[];
  values?: Record<string, string>;
  hasCompletedExtraction: boolean;
  confirmedNotApplicableIds?: number[];
}): MappingSnapshot {
  const definitions = getVersionedFieldDefinitions();
  const naSet = new Set(params.confirmedNotApplicableIds ?? []);
  const byId = new Map<number, MappingCandidateInput[]>();
  const reviewed = new Map(
    applyReviewedValues(params.candidates, params.values ?? {}, params.financialYear)
      .filter((c) => c.sourceLocation === REVIEWED_LOCATION)
      .map((c) => [c.inventoryId, c.value]),
  );

  for (const c of params.candidates) {
    if (!c.inventoryId || c.inventoryId < 1 || c.inventoryId > 564) continue;
    if (c.reviewStatus === "rejected") continue;
    const list = byId.get(c.inventoryId) ?? [];
    list.push(c);
    byId.set(c.inventoryId, list);
  }

  const statusCounts = createEmptyStatusCounts();
  const methodCounts = createEmptyMethodCounts();
  let conflictCount = 0;
  let ocrAnomalyCount = 0;
  let priorYearRejectedCount = 0;

  const fields: ReconciledFieldResult[] = definitions.map((def) => {
    methodCounts[def.populationMethod] += 1;

    if (naSet.has(def.id)) {
      statusCounts.not_applicable_confirmed += 1;
      return {
        definition: def,
        status: "not_applicable_confirmed",
        selectedValue: null,
        candidates: [],
        rejectedPriorYearCount: 0,
        hasConflict: false,
        ocrNumericAnomaly: false,
        ocrReviewRequired: false,
        warnings: [],
      };
    }

    const rawList = byId.get(def.id) ?? [];
    const warnings: string[] = [];

    // Enforce strict financial-year isolation for current-year statement fields
    let rejectedPrior = 0;
    const scoped: MappingCandidateInput[] = [];
    for (const c of rawList) {
      if (
        def.periodRequirement === "current_fy" &&
        c.financialPeriod &&
        c.financialPeriod !== params.financialYear
      ) {
        rejectedPrior += 1;
        continue;
      }
      scoped.push(c);
    }
    if (rejectedPrior > 0) {
      priorYearRejectedCount += rejectedPrior;
      warnings.push(
        `Excluded ${rejectedPrior} candidate(s) from a different financial year.`,
      );
    }

    for (const c of scoped) {
      if (c.warning) warnings.push(c.warning);
    }

    const reviewedValue = reviewed.get(def.id)?.trim();
    if (reviewedValue) {
      statusCounts.approved += 1;
      return {
        definition: def,
        status: "approved",
        selectedValue: reviewedValue,
        candidates: scoped,
        rejectedPriorYearCount: rejectedPrior,
        hasConflict: false,
        ocrNumericAnomaly: false,
        ocrReviewRequired: false,
        warnings: [...new Set(warnings)],
      };
    }

    // A reviewer who cleared the value rejected every extraction for this field.
    const valued = reviewedValue === ""
      ? []
      : scoped.filter((c) => c.value !== null && c.value.trim() !== "");
    if (!valued.length) {
      let status: Phase5FieldStatus;
      if (def.populationMethod === "mca_portal_lookup") {
        status = "requires_portal_lookup";
      } else if (def.populationMethod === "manual_ca_input") {
        status = "requires_manual_input";
      } else if (def.populationMethod === "rule_based_calculation") {
        status = "calculated";
      } else if (!params.hasCompletedExtraction) {
        status = "awaiting_extraction";
      } else {
        status = "missing_information";
      }
      statusCounts[status] += 1;
      return {
        definition: def,
        status,
        selectedValue: null,
        candidates: scoped,
        rejectedPriorYearCount: rejectedPrior,
        hasConflict: false,
        ocrNumericAnomaly: false,
        ocrReviewRequired: false,
        warnings: [...new Set(warnings)],
      };
    }

    const approved = valued.filter(
      (c) => c.reviewStatus === "approved" || c.reviewStatus === "edited",
    );
    const normalizedSet = new Set(
      valued.map((c) => normalizeComparable(c.value!, def.dataType, c.unit)),
    );

    const ocrCandidates = valued.filter(isOcrMethod);
    const nonOcrCandidates = valued.filter(
      (c) => !isOcrMethod(c) && c.origin !== "ai_suggestion",
    );

    // Cross-document OCR numerical/identifier verification
    let ocrNumericAnomaly = false;
    if (ocrCandidates.length > 0 && nonOcrCandidates.length > 0) {
      const ocrNorms = new Set(
        ocrCandidates.map((c) => normalizeComparable(c.value!, def.dataType, c.unit)),
      );
      const refNorms = new Set(
        nonOcrCandidates.map((c) => normalizeComparable(c.value!, def.dataType, c.unit)),
      );
      const disagrees = [...ocrNorms].some((v) => !refNorms.has(v));
      if (disagrees) {
        ocrNumericAnomaly = true;
        ocrAnomalyCount += 1;
        warnings.push(
          "OCR value disagrees with native/structured source; manual verification required.",
        );
      }
    }

    const hasAiSuggestion = valued.some((c) => c.origin === "ai_suggestion");
    const hasConflict = normalizedSet.size > 1;
    const ocrReviewRequired =
      ocrCandidates.length > 0 && nonOcrCandidates.length === 0;

    if (ocrReviewRequired && ["currency", "decimal", "integer", "identifier"].includes(def.dataType)) {
      warnings.push(
        "OCR-only numeric/identifier value; verify against original scanned image.",
      );
    }

    let status: Phase5FieldStatus;
    let selectedValue: string | null = null;

    if (hasConflict) {
      status = "conflicting_information";
      conflictCount += 1;
      // Preserve all candidates; never auto-pick higher AI confidence.
      warnings.push(
        `Conflicting values (${normalizedSet.size}) across sources; human resolution required.`,
      );
    } else if (approved.length > 0) {
      status = "approved";
      selectedValue = approved[0].value;
    } else if (def.populationMethod === "company_master" && valued.some((c) => c.origin === "master")) {
      status = "company_master";
      selectedValue = valued[0].value;
    } else if (ocrReviewRequired || hasAiSuggestion || warnings.some((w) => /conflict|warning|uncertain|missing cached|hidden/i.test(w))) {
      status = "awaiting_review";
      selectedValue = valued[0].value;
    } else {
      status = "extracted";
      selectedValue = valued[0].value;
    }

    statusCounts[status] += 1;
    return {
      definition: def,
      status,
      selectedValue,
      candidates: scoped,
      rejectedPriorYearCount: rejectedPrior,
      hasConflict,
      ocrNumericAnomaly,
      ocrReviewRequired,
      warnings: [...new Set(warnings)],
    };
  });

  return {
    formType: "AOC-4",
    formVersion: AOC4_FORM_VERSION,
    financialYear: params.financialYear,
    totalFields: definitions.length,
    statusCounts,
    methodCounts,
    conflictCount,
    ocrAnomalyCount,
    priorYearRejectedCount,
    fields,
  };
}
