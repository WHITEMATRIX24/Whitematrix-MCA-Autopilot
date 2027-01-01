import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export type PopulationMethod =
  | "document_extraction"
  | "company_master"
  | "rule_based_calculation"
  | "conditional_field"
  | "mca_portal_lookup"
  | "manual_ca_input"
  | "attachment_or_declaration";

export type CoverageFieldStatus =
  | "awaiting_extraction"
  | "extracted_unverified"
  | "missing_information"
  | "conflicting_values"
  | "awaiting_calculation"
  | "requires_manual_input"
  | "not_applicable"
  | "ca_verified";

export interface InventoryItem {
  id: number;
  section: string;
  field: string;
}

export interface SourceRegistryItem {
  id: number;
  expectedSource: string;
  verification: string;
  applicability: string;
  missingPolicy: string;
}

export interface CoverageSourceRef {
  documentId: string | null;
  filename: string | null;
  page: number | null;
  location: string | null;
  snippet: string | null;
  rawValue: string | null;
}

export interface CoverageFieldRow {
  id: number;
  section: string;
  field: string;
  expectedSource: string;
  verification: string;
  applicability: string;
  missingPolicy: string;
  populationMethod: PopulationMethod;
  status: CoverageFieldStatus;
  extractedValue: string | null;
  verifiedValue: string | null;
  candidateCount: number;
  distinctValues: string[];
  sourceReferences: CoverageSourceRef[];
  reviewStatus: string | null;
  validationMessage: string | null;
}

export interface CoverageInputCandidate {
  id: string;
  fieldKey: string;
  documentId: string | null;
  documentName: string | null;
  extractedValue: string | null;
  sourcePage: number | null;
  sourceReference: Record<string, unknown> | null;
  candidateStatus: string;
}

export interface CoverageInputField {
  fieldKey: string;
  verifiedValue: string | null;
  reviewStatus: string;
  validationStatus: string;
  validationMessage: string | null;
}

export interface CoverageInputFact {
  factKey: string;
  factValue: unknown;
  sourceDocumentId: string | null;
  sourceDocumentName: string | null;
  sourcePage: number | null;
  financialYear: string | null;
}

const PIPELINE_DIR = fileURLToPath(
  new URL("../../../backend/app/pipeline/", import.meta.url),
);

let cachedInventory: InventoryItem[] | null = null;
let cachedRegistry: SourceRegistryItem[] | null = null;

export function loadAocInventory(): InventoryItem[] {
  if (!cachedInventory) {
    cachedInventory = JSON.parse(
      readFileSync(`${PIPELINE_DIR}aoc_inventory.json`, "utf8"),
    ) as InventoryItem[];
  }
  return cachedInventory;
}

export function loadAocSourceRegistry(): SourceRegistryItem[] {
  if (!cachedRegistry) {
    cachedRegistry = JSON.parse(
      readFileSync(`${PIPELINE_DIR}aoc_source_registry.json`, "utf8"),
    ) as SourceRegistryItem[];
  }
  return cachedRegistry;
}

// Explicit inventory ID -> canonical filing_field / company_fact key bindings
// matching backend/app/pipeline/inventory.py KEYS and derived mappings.
export const INVENTORY_ID_TO_KEY: Readonly<Record<number, string>> = {
  1: "cin",
  2: "authorisedCapital",
  3: "memberCount",
  4: "companyName",
  5: "registeredOffice",
  6: "companyEmail",
  7: "financialYearStart",
  8: "financialYearEnd",
  9: "boardApprovalDate",
  10: "statementNature",
  12: "adoptedAtAdjournedAgm",
  31: "agmHeld",
  32: "agmDate",
  33: "agmDueDate",
  34: "agmExtensionGranted",
  35: "agmExtensionSrn",
  36: "extendedAgmDueDate",
  37: "agmNotHeldReason",
  42: "subsidiaryAssociateOrJointVenture",
  43: "adt1Srn",
  44: "auditorCount",
  47: "auditorFrn",
  48: "auditorName",
  58: "membershipNumber",
  77: "financialYearEnd",
  78: "shareCapital",
  79: "reserves",
  80: "warrants",
  82: "longBorrowings",
  83: "deferredTaxLiabilities",
  84: "otherNonCurrentLiabilities",
  85: "longProvisions",
  86: "shortBorrowings",
  87: "msmePayables",
  88: "otherPayables",
  89: "otherCurrentLiabilities",
  90: "shortProvisions",
  91: "combinedTotal",
  92: "ppe",
  93: "intangibles",
  94: "capitalWork",
  95: "intangibleDevelopment",
  96: "nonCurrentInvestments",
  97: "deferredTaxAssets",
  98: "longAdvances",
  99: "otherNonCurrentAssets",
  100: "currentInvestments",
  101: "inventories",
  102: "tradeReceivables",
  103: "cashEquivalents",
  104: "shortAdvances",
  105: "otherCurrentAssets",
  106: "totalAssets",
  318: "financialYearEnd",
  329: "totalIncome",
  330: "materialsConsumed",
  331: "stockPurchases",
  335: "employeeBenefits",
  337: "auditFees",
  340: "financeCosts",
  341: "depreciationExpense",
  342: "otherExpenses",
  343: "totalExpenses",
  344: "preExceptional",
  345: "exceptionalItems",
  346: "preExtraordinary",
  347: "extraordinaryItems",
  348: "profitBeforeTax",
  349: "currentTax",
  350: "deferredTax",
  355: "profitAfterTax",
  380: "basicEPS",
  381: "dilutedEPS",
  397: "relatedPartyTransactions",
  414: "auditorOpinion",
  415: "basisOfOpinion",
  419: "managementResponsibilities",
  420: "auditResponsibilities",
  475: "boardMeetingCount",
  506: "directorsResponsibility",
  521: "dividendProposal",
  524: "riskManagement",
  525: "technology",
  526: "energy",
  551: "employeeDisclosure",
  552: "femaleEmployees",
  553: "maleEmployees",
  554: "transgenderEmployees",
};

const CALCULATED_IDS = new Set<number>([
  91, 106, 329, 343, 344, 346, 348, 355, 356, 357, 358, 359, 377, 380, 381, 382,
  383, 479, 483, 487, 491, 495, 499,
]);

const PORTAL_LOOKUP_IDS = new Set<number>([3, 6, 35, 36, 43, 45, 46, 57, 58]);

export function classifyPopulationMethod(
  item: InventoryItem,
  source: SourceRegistryItem,
): PopulationMethod {
  const sec = item.section.toLowerCase();
  const label = item.field.toLowerCase();
  const src = source.expectedSource.toLowerCase();

  if (
    sec.startsWith("11") ||
    src.includes("authenticated signed financial statements") ||
    label.includes("attachment") ||
    label.includes("declaration") ||
    label.includes("dsc")
  ) {
    return "attachment_or_declaration";
  }

  if (CALCULATED_IDS.has(item.id) || label.includes("%") || label.startsWith("total ")) {
    return "rule_based_calculation";
  }

  if (PORTAL_LOOKUP_IDS.has(item.id) || label.includes("srn") || label.includes("filing date")) {
    return "mca_portal_lookup";
  }

  if (
    src.includes("company profile") ||
    src.includes("mca record") ||
    src.includes("group structure") ||
    src.includes("authorised signatory")
  ) {
    return "company_master";
  }

  if (
    label.includes("if yes") ||
    label.includes("adjourned") ||
    label.includes("extension") ||
    label.includes("provisional") ||
    label.includes("reason agm not held") ||
    label.includes("holding ") ||
    label.includes("subsidiary") ||
    label.includes("csr") ||
    label.includes("secretarial audit") ||
    label.includes("cost records") ||
    label.includes("cag") ||
    src.includes("applicability confirmation")
  ) {
    return "conditional_field";
  }

  if (
    src.includes("confirmation") ||
    src.includes("verified classification") ||
    label.includes("reply to remarks") ||
    label.includes("comments of board")
  ) {
    return "manual_ca_input";
  }

  return "document_extraction";
}

function extractFactValue(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string") return raw.trim() || null;
  if (typeof raw === "number" || typeof raw === "boolean") return String(raw);
  if (typeof raw === "object" && "value" in raw) {
    const inner = (raw as { value?: unknown }).value;
    if (inner === null || inner === undefined) return null;
    return String(inner).trim() || null;
  }
  return null;
}

export function buildAocCoverageReport(params: {
  company: { id: string; name: string; cin: string };
  financialYear: string;
  filing: {
    id: string;
    formType: string;
    formVersion: string;
    financialYear: string;
    status: string;
  } | null;
  documentCount: number;
  hasCompletedExtraction: boolean;
  candidates: CoverageInputCandidate[];
  filingFields: CoverageInputField[];
  companyFacts: CoverageInputFact[];
}) {
  const inventory = loadAocInventory();
  const registry = loadAocSourceRegistry();

  const candidatesByInvId = new Map<number, CoverageInputCandidate[]>();
  const candidatesByKey = new Map<string, CoverageInputCandidate[]>();
  for (const c of params.candidates) {
    const ref = c.sourceReference ?? {};
    const invId =
      typeof ref.inventoryId === "number" && ref.inventoryId >= 1 && ref.inventoryId <= 564
        ? ref.inventoryId
        : null;
    if (invId !== null) {
      const list = candidatesByInvId.get(invId) ?? [];
      list.push(c);
      candidatesByInvId.set(invId, list);
    }
    const keyMatch = c.fieldKey.match(/^inventory(\d+)$/);
    if (keyMatch) {
      const n = Number(keyMatch[1]);
      if (n >= 1 && n <= 564 && n !== invId) {
        const list = candidatesByInvId.get(n) ?? [];
        list.push(c);
        candidatesByInvId.set(n, list);
      }
    }
    const byKey = candidatesByKey.get(c.fieldKey) ?? [];
    byKey.push(c);
    candidatesByKey.set(c.fieldKey, byKey);
  }

  const fieldsByKey = new Map(params.filingFields.map((f) => [f.fieldKey, f]));
  const factsByKey = new Map<string, CoverageInputFact>();
  for (const fact of params.companyFacts) {
    if (fact.financialYear === null || fact.financialYear === params.financialYear) {
      factsByKey.set(fact.factKey, fact);
    }
  }

  const statusCounts: Record<CoverageFieldStatus, number> = {
    awaiting_extraction: 0,
    extracted_unverified: 0,
    missing_information: 0,
    conflicting_values: 0,
    awaiting_calculation: 0,
    requires_manual_input: 0,
    not_applicable: 0,
    ca_verified: 0,
  };

  const methodCounts: Record<PopulationMethod, number> = {
    document_extraction: 0,
    company_master: 0,
    rule_based_calculation: 0,
    conditional_field: 0,
    mca_portal_lookup: 0,
    manual_ca_input: 0,
    attachment_or_declaration: 0,
  };

  const sectionTotals = new Map<
    string,
    { section: string; total: number; verified: number; extracted: number; conflicts: number; missing: number }
  >();

  const rows: CoverageFieldRow[] = inventory.map((item, idx) => {
    const source = registry[idx];
    const populationMethod = classifyPopulationMethod(item, source);
    methodCounts[populationMethod] += 1;

    const canonicalKey = INVENTORY_ID_TO_KEY[item.id];
    const matchedCandidates = [
      ...(candidatesByInvId.get(item.id) ?? []),
      ...(canonicalKey ? candidatesByKey.get(canonicalKey) ?? [] : []),
    ];
    const uniqueCandidates = Array.from(
      new Map(matchedCandidates.map((c) => [c.id, c])).values(),
    );

    const filingField =
      fieldsByKey.get(`inventory${item.id}`) ??
      (canonicalKey ? fieldsByKey.get(canonicalKey) : undefined);

    const fact = canonicalKey ? factsByKey.get(canonicalKey) : undefined;
    const factValue = fact ? extractFactValue(fact.factValue) : null;

    const distinctValues = Array.from(
      new Set(
        uniqueCandidates
          .map((c) => c.extractedValue?.trim())
          .filter((v): v is string => Boolean(v)),
      ),
    );

    const sourceReferences: CoverageSourceRef[] = uniqueCandidates.map((c) => {
      const ref = c.sourceReference ?? {};
      return {
        documentId: c.documentId,
        filename: c.documentName ?? (typeof ref.filename === "string" ? ref.filename : null),
        page: c.sourcePage ?? (typeof ref.page === "number" ? ref.page : null),
        location: typeof ref.location === "string" ? ref.location : null,
        snippet: typeof ref.snippet === "string" ? ref.snippet : null,
        rawValue: c.extractedValue,
      };
    });

    if (fact && factValue && sourceReferences.length === 0) {
      sourceReferences.push({
        documentId: fact.sourceDocumentId,
        filename: fact.sourceDocumentName ?? "Verified Company Master",
        page: fact.sourcePage,
        location: "company_facts",
        snippet: null,
        rawValue: factValue,
      });
    }

    let status: CoverageFieldStatus;
    const verifiedValue =
      (filingField && ["approved", "edited"].includes(filingField.reviewStatus)
        ? filingField.verifiedValue
        : null) ?? factValue;

    const isConfirmedNa =
      Boolean(
        filingField &&
          filingField.reviewStatus === "approved" &&
          /^(?:not applicable|n\/a)$/i.test((filingField.verifiedValue ?? "").trim()),
      ) ||
      Boolean(factValue && /^(?:not applicable|n\/a)$/i.test(factValue.trim()));

    if (isConfirmedNa) {
      status = "not_applicable";
    } else if (verifiedValue) {
      status = "ca_verified";
    } else if (distinctValues.length > 1 || filingField?.validationStatus === "conflict") {
      status = "conflicting_values";
    } else if (distinctValues.length === 1) {
      status = "extracted_unverified";
    } else if (filingField?.reviewStatus === "rejected") {
      status = "missing_information";
    } else if (
      populationMethod === "manual_ca_input" ||
      populationMethod === "attachment_or_declaration" ||
      populationMethod === "mca_portal_lookup"
    ) {
      status = "requires_manual_input";
    } else if (populationMethod === "rule_based_calculation") {
      status = "awaiting_calculation";
    } else if (params.hasCompletedExtraction) {
      status = "missing_information";
    } else {
      status = "awaiting_extraction";
    }

    statusCounts[status] += 1;

    const sec = sectionTotals.get(item.section) ?? {
      section: item.section,
      total: 0,
      verified: 0,
      extracted: 0,
      conflicts: 0,
      missing: 0,
    };
    sec.total += 1;
    if (status === "ca_verified" || status === "not_applicable") sec.verified += 1;
    if (status === "extracted_unverified") sec.extracted += 1;
    if (status === "conflicting_values") sec.conflicts += 1;
    if (status === "missing_information") sec.missing += 1;
    sectionTotals.set(item.section, sec);

    return {
      id: item.id,
      section: item.section,
      field: item.field,
      expectedSource: source.expectedSource,
      verification: source.verification,
      applicability: source.applicability,
      missingPolicy: source.missingPolicy,
      populationMethod,
      status,
      extractedValue: status === "conflicting_values" ? null : distinctValues[0] ?? null,
      verifiedValue,
      candidateCount: uniqueCandidates.length,
      distinctValues,
      sourceReferences,
      reviewStatus: filingField?.reviewStatus ?? null,
      validationMessage: filingField?.validationMessage ?? null,
    };
  });

  return {
    company: params.company,
    financialYear: params.financialYear,
    filing: params.filing,
    documentCount: params.documentCount,
    hasCompletedExtraction: params.hasCompletedExtraction,
    totalFields: inventory.length,
    statusCounts,
    methodCounts,
    sections: Array.from(sectionTotals.values()),
    fields: rows,
  };
}
