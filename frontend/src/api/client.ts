import type {
  CompanyRecord,
  DocumentRecord,
  ExtractionCategory,
  ExtractionFieldItem,
  VerifiedCompanyFact,
} from "../types/workspace.js";

export const API_BASE = (import.meta.env.VITE_API_BASE ?? "http://localhost:4000/api/v1").replace(/\/$/, "");
/** Marks the local sample session. Its requests are answered in the browser and never leave it. */
export const SAMPLE_TOKEN = "sample-session";
/** Sent on window when the server no longer accepts the session's token. */
export const SESSION_ENDED = "mca-session-ended";

export const request: typeof fetch = async (input, init) => {
  const authorization = new Headers(init?.headers).get("Authorization");
  if (authorization === `Bearer ${SAMPLE_TOKEN}`)
    return (await import("./sampleServer.js")).sampleRequest(String(input).slice(API_BASE.length), init);
  const res = await fetch(input, init);
  if (res.status === 401 && authorization) window.dispatchEvent(new Event(SESSION_ENDED));
  return res;
};

/** Posts to a sign-in route, which takes no token. */
async function authRequest(path: string, body: object, failure: string) {
  if (!(API_BASE==="/api/v1" && window.location.hostname==="127.0.0.1") && !API_BASE.startsWith("https://") && !(import.meta.env.DEV && /^http:\/\/(localhost|127\.0\.0\.1):4000\/api\/v1$/.test(API_BASE))) throw new Error("Office sign-in requires an HTTPS API.");
  const res = await request(API_BASE + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .catch(() => { throw new Error("The server can't be reached. Check that it is running, then try again."); });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || failure);
  return data;
}

export async function fetchOfficeToken(email: string, password: string): Promise<{ accessToken: string; role: string }> {
  const data = await authRequest("/auth/login", { email, password }, "Unable to sign in.");
  if (!data.accessToken) throw new Error("Unable to sign in.");
  return data;
}

/** `active` means the account can sign in already: it is the first one, so it runs the app. */
export const requestAccount = (account: { fullName: string; email: string; password: string; role: string }): Promise<{ active: boolean; message: string }> =>
  authRequest("/auth/register", account, "Unable to send the request.");

/** True while the app has no administrator and this browser is on the computer that runs it. */
export const needsFirstAccount = async (): Promise<boolean> =>
  request(`${API_BASE}/auth/setup`).then(async (res) => res.ok && (await res.json()).firstAccount === true, () => false);

export interface HealthStatusResponse {
  status: "ok" | "degraded";
  service: string;
  environment: string;
  database: "ok" | "error";
  supportedForms: string[];
  timestamp: string;
}

export async function fetchServerHealth(): Promise<HealthStatusResponse> {
  const res = await request(`${API_BASE}/health`);
  if (!res.ok) {
    throw new Error(`Health check failed (${res.status})`);
  }
  return (await res.json()) as HealthStatusResponse;
}

export interface CreateCompanyInput {
  name: string;
  cin: string;
  pan?: string;
  companyType: string;
  incorporationDate?: string;
  financialYearEnd: string;
  registeredAddress?: string;
}

export async function createCompany(
  token: string,
  payload: CreateCompanyInput,
): Promise<CompanyRecord> {
  const res = await request(`${API_BASE}/companies`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    company?: CompanyRecord;
    error?: string;
  };
  if (!res.ok || !data.company) {
    throw new Error(data.error ?? `Failed to create company (${res.status})`);
  }
  return data.company;
}

export async function fetchLiveCompanies(token: string): Promise<CompanyRecord[]> {
  const res = await request(`${API_BASE}/companies`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch companies (${res.status})`);
  }
  const data = (await res.json()) as { companies: CompanyRecord[] };
  return data.companies;
}

interface RawServerDocument {
  supportingEvidence?:DocumentRecord["supportingEvidence"];
  id: string;
  companyId: string;
  filename: string;
  fileType: "pdf" | "jpg" | "png" | "docx" | "xlsx" | "csv";
  docType: string;
  detectedLabels?: string[];
  detectedFormat?: string;
  requiresManualConfirmation?: boolean;
  fileSizeBytes: number;
  pageCount: number | null;
  scanStatus: "pending" | "clean" | "infected";
  processingStatus: DocumentRecord["processingStatus"];
  errorMessage?: string | null;
  uploadedAt: string;
  uploadedBy?: { fullName: string } | null;
  ocrMetadata?: {
    pages?: Array<{ pageNumber: number; text: string }>;
  } | null;
}

export async function fetchCompanyDocuments(
  token: string,
  companyId: string,year="",
): Promise<DocumentRecord[]> {
  const res = await request(`${API_BASE}/companies/${companyId}/documents?financialYear=${encodeURIComponent(year)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Failed to load documents (${res.status})`);
  }
  const data = (await res.json()) as { documents: RawServerDocument[] };
  return data.documents.map((d) => ({
    id: d.id,
    companyId: d.companyId,
    filename: d.filename,
    fileType: d.fileType,
    docType: d.docType,
    detectedLabels: d.detectedLabels,
    detectedFormat: d.detectedFormat,
    requiresManualConfirmation: d.requiresManualConfirmation,
    supportingEvidence:d.supportingEvidence,
    fileSizeBytes: d.fileSizeBytes,
    pageCount: d.pageCount ?? 1,
    scanStatus: d.scanStatus,
    processingStatus: d.processingStatus,
    errorMessage: d.errorMessage ?? null,
    uploadedAt: d.uploadedAt,
    uploadedBy: d.uploadedBy?.fullName ?? "an unknown user",
    objectUrl: token === SAMPLE_TOKEN ? undefined : `${API_BASE}/companies/${d.companyId}/documents/${d.id}/file`,
    pages: toPages(d.filename, d.ocrMetadata?.pages),
  }));
}

const toPages = (filename: string, pages: Array<{ pageNumber: number; text: string }> = []): DocumentRecord["pages"] =>
  pages.map((p) => ({
    pageNumber: p.pageNumber,
    heading: `${filename} — Page ${p.pageNumber}`,
    lines: p.text.split("\n"),
    highlights: {},
  }));

/** The text read from one document. The list leaves it out because it can be long. */
export async function fetchDocumentPages(token: string, doc: DocumentRecord, signal?: AbortSignal): Promise<DocumentRecord["pages"]> {
  if (!doc.objectUrl) return doc.pages;
  const res = await request(doc.objectUrl.replace(/\/file$/, "/pages"), { headers: { Authorization: `Bearer ${token}` }, signal });
  if (!res.ok) throw new Error(`Failed to load the document text (${res.status})`);
  return toPages(doc.filename, ((await res.json()) as { pages?: Array<{ pageNumber: number; text: string }> } | null)?.pages);
}

export async function triggerDocumentExtraction(
  token: string,
  companyId: string,
  documentId: string,
): Promise<{ jobId: string }> {
  const res = await request(
    `${API_BASE}/companies/${companyId}/documents/${documentId}/extract`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Failed to start extraction (${res.status})`);
  }
  return (await res.json()) as { jobId: string };
}

export async function uploadCompanyDocument(
  token: string,
  companyId: string,
  file: File,
  docType: string,
  formType = "AOC-4",
  financialYear = "",
): Promise<{ documentId: string; jobId: string }> {
  const form = new FormData();
  form.append("file", file);
  form.append("docType", docType);
  form.append("formType", formType);
  if (financialYear) form.append("financialYear",financialYear);

  const res = await request(`${API_BASE}/companies/${companyId}/documents`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });

  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Upload failed (${res.status})`);
  }

  const data = (await res.json()) as { document: { id: string }; jobId: string };
  return { documentId: data.document.id, jobId: data.jobId };
}

export async function fetchJobStatus(
  token: string,
  jobId: string,
): Promise<{ status: string; currentStage: string | null; errorMessage: string | null; resultSummary?: {formType?: string; financialYear?: string} }> {
  const res = await request(`${API_BASE}/jobs/${jobId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch job (${res.status})`);
  }
  const data = (await res.json()) as {
    job: { status: string; currentStage: string | null; errorMessage: string | null; resultSummary?: {formType?: string; financialYear?: string} };
  };
  return data.job;
}

const SECTION_TO_CATEGORY: Record<string, ExtractionCategory> = {
  "Company Details": "Company Information",
  "Director Particulars": "Director Information",
  "Filing Purpose": "Resolution Details",
};

export async function fetchExtractionReview(
  token: string,
  companyId: string,
  formType = "AOC-4",
  financialYear = "",
): Promise<{ filingId: string | null; fields: ExtractionFieldItem[] }> {
  const res = await request(`${API_BASE}/companies/${companyId}/extraction-review?formType=${encodeURIComponent(formType)}&financialYear=${encodeURIComponent(financialYear)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch extraction review (${res.status})`);
  }
  const data = (await res.json()) as {
    filing: { id: string } | null;
    fields: Array<{
      id: string;
      filingId: string;
      fieldKey: string;
      fieldLabel: string;
      section: string;
      verifiedValue: string | null;
      validationStatus: ExtractionFieldItem["validationStatus"];
      validationMessage: string | null;
      reviewStatus: ExtractionFieldItem["reviewStatus"];
      reviewedAt: string | null;
      reviewedBy?: { fullName: string } | null;
      selectedCandidate?: {
        id: string;
        extractedValue: string | null;
        confidenceScore: number | null;
        sourcePage: number | null;
        sourceReference?: { snippet?: string } | null;
        document?: { id: string; filename: string } | null;
      } | null;
    }>;
    candidates: Array<{
      id: string;
      fieldKey: string;
      extractedValue: string | null;
      confidenceScore: number | null;
      sourcePage: number | null;
      candidateStatus: "pending" | "selected" | "superseded" | "rejected";
      sourceReference?: { snippet?: string } | null;
      document?: { id: string; filename: string } | null;
    }>;
  };

  if (!data.filing) {
    return { filingId: null, fields: [] };
  }

  const mappedFields: ExtractionFieldItem[] = data.fields.map((f) => {
    const fieldCands = data.candidates
      .filter((c) => c.fieldKey === f.fieldKey)
      .map((c) => ({
        id: c.id,
        documentId: c.document?.id ?? "",
        documentName: c.document?.filename ?? "Unknown",
        pageNumber: c.sourcePage ?? 1,
        extractedValue: c.extractedValue ?? "",
        evidenceSnippet: c.sourceReference?.snippet ?? "",
        confidenceScore: c.confidenceScore ?? 0,
        status: c.candidateStatus,
      }));

    return {
      id: f.id,
      filingId: f.filingId,
      formType,
      fieldKey: f.fieldKey,
      fieldLabel: f.fieldLabel,
      category: (f.section === "MCA / ROC" ? "Company Information" : SECTION_TO_CATEGORY[f.section]) ?? "Appointment Details",
      extractedValue: f.selectedCandidate?.extractedValue ?? fieldCands[0]?.extractedValue ?? null,
      verifiedValue: f.verifiedValue,
      sourceDocumentId: f.selectedCandidate?.document?.id ?? fieldCands[0]?.documentId ?? null,
      sourceDocumentName:
        f.selectedCandidate?.document?.filename ?? fieldCands[0]?.documentName ?? null,
      pageNumber: f.selectedCandidate?.sourcePage ?? fieldCands[0]?.pageNumber ?? null,
      evidenceSnippet:
        f.selectedCandidate?.sourceReference?.snippet ?? fieldCands[0]?.evidenceSnippet ?? null,
      confidenceScore:
        f.selectedCandidate?.confidenceScore ?? fieldCands[0]?.confidenceScore ?? null,
      validationStatus: f.validationStatus,
      validationMessage: f.validationMessage,
      reviewStatus: f.reviewStatus,
      reviewedBy: f.reviewedBy?.fullName ?? null,
      reviewedAt: f.reviewedAt,
      candidates: fieldCands,
    };
  });

  return { filingId: data.filing.id, fields: mappedFields };
}

export async function submitFieldReview(
  token: string,
  filingId: string,
  fieldKey: string,
  body: { action: "approve" | "select" | "correct" | "reject"; candidateId?: string; correctedValue?: string },
): Promise<void> {
  const res = await request(`${API_BASE}/filings/${filingId}/fields/${fieldKey}/review`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Review failed (${res.status})`);
  }
}

export async function promoteFieldToFact(
  token: string,
  filingId: string,
  fieldKey: string,
): Promise<void> {
  const res = await request(`${API_BASE}/filings/${filingId}/fields/${fieldKey}/promote`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Promote failed (${res.status})`);
  }
}

export async function fetchCompanyFacts(
  token: string,
  companyId: string,
): Promise<VerifiedCompanyFact[]> {
  const res = await request(`${API_BASE}/companies/${companyId}/facts`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch facts (${res.status})`);
  }
  const data = (await res.json()) as {
    facts: Array<{
      id: string;
      companyId: string;
      factKey: string;
      factValue: { value?: string; label?: string };
      financialYear: string | null;
      version: number;
      isCurrent: boolean;
      sourcePage: number | null;
      verifiedAt: string;
      sourceDocument?: { filename: string } | null;
      verifiedBy?: { fullName: string } | null;
    }>;
  };

  const grouped = new Map<string, VerifiedCompanyFact>();
  for (const row of data.facts) {
    const val = row.factValue?.value ?? "";
    const label = row.factValue?.label ?? row.factKey;
    const entry = {
      version: row.version,
      approvedValue: val,
      sourceDocumentName: row.sourceDocument?.filename ?? "Manual Verification",
      sourcePage: row.sourcePage,
      reviewedBy: row.verifiedBy?.fullName ?? "Not recorded",
      verifiedAt: row.verifiedAt,
      isCurrent: row.isCurrent,
    };

    const existing = grouped.get(row.factKey);
    if (!existing) {
      grouped.set(row.factKey, {
        id: row.id,
        companyId: row.companyId,
        factKey: row.factKey,
        fieldLabel: label,
        approvedValue: val,
        financialYear: row.financialYear,
        version: row.version,
        sourceDocumentName: entry.sourceDocumentName,
        sourcePage: row.sourcePage,
        reviewedBy: entry.reviewedBy,
        verifiedAt: row.verifiedAt,
        history: [entry],
      });
    } else {
      existing.history.push(entry);
    }
  }

  return Array.from(grouped.values());
}

export async function removeCompanyDocument(token:string, companyId:string, documentId:string) {
  const res = await request(`${API_BASE}/companies/${companyId}/documents/${documentId}`, {
    method:"DELETE", headers:{Authorization:"Bearer "+token},
  });
  if (!res.ok) throw new Error((await res.json().catch(()=>({}))).error ?? "Could not remove document.");
}

export interface AccountRecord {
  id: string; email: string; fullName: string; role: string; isActive: boolean;
  /** Asked for an account on the login page and has had no answer yet. */
  waiting: boolean;
}
async function accountCall(token: string, path: string, body?: object) {
  const res = await request(`${API_BASE}/auth/accounts${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, ...(body && { "Content-Type": "application/json" }) },
    body: body && JSON.stringify(body),
  }).catch(() => { throw new Error("The server can't be reached. Check that it is running, then try again."); });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "No change was made.");
  return data;
}
export const listAccounts = async (token: string): Promise<AccountRecord[]> => (await accountCall(token, "")).accounts;
export const createAccount = (token: string, account: { fullName: string; email: string; role: string; password: string }) => accountCall(token, "", account);
export const approveAccount = (token: string, id: string, role: string) => accountCall(token, `/${id}/approve`, { role, verifiedFirmMember: true });
export const setAccountPassword = (token: string, id: string, password: string) => accountCall(token, `/${id}/password`, { password });
export const setAccountActive = (token: string, id: string, isActive: boolean) => accountCall(token, `/${id}/active`, { isActive });

export type AocPopulationMethod =
  | "document_extraction"
  | "company_master"
  | "rule_based_calculation"
  | "conditional_field"
  | "mca_portal_lookup"
  | "manual_ca_input"
  | "attachment_or_declaration";

export type AocCoverageStatus =
  | "awaiting_extraction"
  | "extracted_unverified"
  | "missing_information"
  | "conflicting_values"
  | "awaiting_calculation"
  | "requires_manual_input"
  | "not_applicable"
  | "ca_verified";

export interface AocCoverageField {
  id: number;
  section: string;
  field: string;
  expectedSource: string;
  verification: string;
  applicability: string;
  missingPolicy: string;
  populationMethod: AocPopulationMethod;
  status: AocCoverageStatus;
  extractedValue: string | null;
  verifiedValue: string | null;
  candidateCount: number;
  distinctValues: string[];
  sourceReferences: Array<{
    documentId: string | null;
    filename: string | null;
    page: number | null;
    location: string | null;
    snippet: string | null;
    rawValue: string | null;
  }>;
  reviewStatus: string | null;
  validationMessage: string | null;
}

export interface AocCoverageReport {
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
  totalFields: number;
  statusCounts: Record<AocCoverageStatus, number>;
  methodCounts: Record<AocPopulationMethod, number>;
  sections: Array<{
    section: string;
    total: number;
    verified: number;
    extracted: number;
    conflicts: number;
    missing: number;
  }>;
  fields: AocCoverageField[];
}

export async function fetchAocCoverage(
  token: string,
  companyId: string,
  financialYear: string,
): Promise<AocCoverageReport> {
  const qs = new URLSearchParams({ financialYear });
  const res = await request(`${API_BASE}/companies/${companyId}/aoc-coverage?${qs}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Failed to load 564-field coverage (${res.status})`);
  }
  return (await res.json()) as AocCoverageReport;
}

export interface MasterVersionSummary {
  id: string;
  kind: "company" | "director" | "auditor";
  recordKey: string;
  data: Record<string, string>;
  version: number;
  status: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  verifiedAt?: string | null;
  verifier?: { fullName: string } | null;
}

export interface CompanyMasterSummary {
  id: string;
  name: string;
  cin: string;
  pan?: string | null;
  companyType: string;
  registeredAddress?: string | null;
  years: Array<{ label: string }>;
  master: MasterVersionSummary[];
}

export async function fetchCompanyMasterSummary(
  token: string,
  companyId: string,
): Promise<CompanyMasterSummary> {
  const res = await request(`${API_BASE}/companies/${companyId}/master`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Unable to load company master (${res.status}).`);
  }
  return (await res.json()) as CompanyMasterSummary;
}

export async function archiveCompany(
  token: string,
  companyId: string,
): Promise<void> {
  const res = await request(`${API_BASE}/companies/${companyId}/archive`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Failed to remove company (${res.status}).`);
  }
}

export async function ensureFinancialYear(
  token: string,
  companyId: string,
  label: string,
): Promise<void> {
  const res = await request(`${API_BASE}/companies/${companyId}/master`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action: "year", label }),
  });
  // 409 occurs only when the FY already exists (or conflict) — safe if already listed before calling.
  if (!res.ok && res.status !== 409) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Unable to create financial year ${label} (${res.status}).`);
  }
}

export interface AocMappingCandidate {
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

export interface AocMappingField {
  definition: {
    id: number;
    section: string;
    label: string;
    formVersion: string;
    populationMethod: string;
    dataType: string;
    expectedSources: string[];
    manualInputRequired: boolean;
  };
  status: string;
  selectedValue: string | null;
  candidates: AocMappingCandidate[];
  hasConflict: boolean;
  ocrNumericAnomaly: boolean;
  ocrReviewRequired: boolean;
  warnings: string[];
}

export interface AocMappingSnapshot {
  formType: "AOC-4";
  formVersion: string;
  financialYear: string;
  totalFields: number;
  statusCounts: Record<string, number>;
  conflictCount: number;
  ocrAnomalyCount: number;
  priorYearRejectedCount: number;
  fields: AocMappingField[];
}

export interface AocValidationIssue {
  ruleId: string;
  ruleVersion: string;
  formVersion: string;
  ruleStatus: "verified_mca" | "pending_ca_confirmation";
  category: string;
  severity: "blocking_error" | "warning" | "info" | "missing_mandatory" | "conditional_required" | "conflict";
  affectedFieldKey: string;
  inventoryId?: number | null;
  sourceEvidence: Array<{ location: string; value: string | null; method: string }>;
  extractedValue: string | null;
  expectedRelationship: string;
  actualValue: string | null;
  difference: string | null;
  reason: string;
  correctiveAction: string;
}

export interface AocValidationReport {
  companyId: string;
  companyCin: string;
  financialYear: string;
  formVersion: string;
  ruleVersion: string;
  approvalBlocked: boolean;
  severityCounts: Record<string, number>;
  issueCount: number;
  issues: AocValidationIssue[];
  checksSummary: {
    passedRuleIds: string[];
    notExecutedRules: Array<{ ruleId: string; reason: string }>;
  };
  aiNotice: string;
}

export interface EmployeeApprovalStatus {
  filingId: string | null;
  status: string;
  /** False when nobody but the person asking could approve this filing. */
  hasApprover?: boolean;
  latestRevision?: number;
  latestEmployeeApproval: {
    id: string;
    revision: number;
    actorId: string | null;
    createdAt: string;
  } | null;
  latestReturn?: {
    id: string;
    revision: number;
    snapshot: { remarks?: string; fieldComments?: Record<string, string>; returnedByEmail?: string; returnedAt?: string };
    createdAt: string;
  } | null;
}

export async function fetchAocMapping(
  token: string,
  companyId: string,
  financialYear: string,
): Promise<AocMappingSnapshot> {
  const res = await request(
    `${API_BASE}/companies/${companyId}/aoc-mapping?${new URLSearchParams({ financialYear })}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Failed to load 564-field mapping (${res.status})`);
  }
  return (await res.json()) as AocMappingSnapshot;
}

export async function fetchAocValidation(
  token: string,
  companyId: string,
  financialYear: string,
): Promise<AocValidationReport> {
  const res = await request(
    `${API_BASE}/companies/${companyId}/aoc-validation?${new URLSearchParams({ financialYear })}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Failed to load validation report (${res.status})`);
  }
  return (await res.json()) as AocValidationReport;
}

export async function fetchEmployeeApprovalStatus(
  token: string,
  companyId: string,
  financialYear: string,
): Promise<EmployeeApprovalStatus> {
  const res = await request(
    `${API_BASE}/companies/${companyId}/employee-approval-status?${new URLSearchParams({ financialYear })}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) {
    throw new Error(`Failed to load approval status (${res.status})`);
  }
  return (await res.json()) as EmployeeApprovalStatus;
}

export async function saveEmployeeFieldCorrection(
  token: string,
  companyId: string,
  fieldKey: string,
  payload: { financialYear: string; value: string; fieldLabel: string; section: string },
): Promise<void> {
  const res = await request(
    `${API_BASE}/companies/${companyId}/aoc-fields/${encodeURIComponent(fieldKey)}/correct`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Failed to save correction (${res.status})`);
  }
}

export async function submitEmployeeApproveAll(
  token: string,
  companyId: string,
  payload: {
    financialYear: string;
    datasetConfirmed: boolean;
    warningsAcknowledged?: boolean;
    expectedRevision?: number;
    notes?: string;
  },
): Promise<{ status: string; approval: { id: string; revision: number; createdAt: string } }> {
  const res = await request(`${API_BASE}/companies/${companyId}/employee-approve-all`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    status?: string;
    approval?: { id: string; revision: number; createdAt: string };
  };
  if (!res.ok) {
    throw new Error(body.error ?? `Employee approval blocked (${res.status})`);
  }
  return { status: body.status!, approval: body.approval! };
}

export type ReviewIssue = { ruleId: string; severity: string; reason: string };

export interface CaQueueItem {
  filingId: string;
  companyId: string;
  companyName: string;
  companyCin: string;
  financialYear: string;
  status: string;
  datasetRevision: number;
  employeeEmail: string | null;
  employeeApprovedAt: string | null;
  caApprovedAt: string | null;
  lastReturnRemarks: string | null;
  /** Why this filing cannot be approved as it stands. */
  blockers?: string[];
  approvals?: Array<{ revision: number; approvedAt: string; approvedBy: string; invalidatedAt: string | null }>;
}

export interface CaSnapshot {
  companyName?: string;
  companyCin?: string;
  financialYear?: string;
  datasetHash?: string | null;
  formVersion?: string;
  actorEmail?: string;
  approvedAt?: string;
  notes?: string;
  fields?: Array<{
    id: number;
    section: string;
    label: string;
    status: string;
    selectedValue: string | null;
    warnings: string[];
    candidates: Array<{
      sourceLocation: string;
      value: string | null;
      method: string;
      sourceDocumentId?: string | null;
      sourcePage?: number | null;
    }>;
  }>;
  corrections?: Array<{ fieldKey: string; verifiedValue: string | null }>;
  validationSummary?: Record<string, number>;
  validationIssues?: ReviewIssue[];
}

export interface CaApprovalRecord { id: string; revision: number; createdAt: string; snapshot?: CaSnapshot }

export interface CaReviewDetail {
  filingId: string;
  status: string;
  latestRevision: number;
  employeeApproval: { id: string; revision: number; snapshot: CaSnapshot } | null;
  caApproval: CaApprovalRecord | null;
  latestReturn: { snapshot: { remarks?: string } } | null;
  history?: Array<{ id: string; revision: number; trigger: string; createdAt: string }>;
  blockers?: string[];
  approvals?: CaApprovalRecord[];
}

type CaTarget = Pick<CaQueueItem, "companyId" | "financialYear">;

async function caRequest<T>(token: string, path: string, failure: string, body?: object): Promise<T> {
  const res = await request(API_BASE + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `${failure} (${res.status})`);
  return data as T;
}

export const fetchCaQueue = async (token: string) =>
  (await caRequest<{ queue: CaQueueItem[] }>(token, "/ca-review/queue", "Could not load submitted filings")).queue;

export const fetchCaReview = (token: string, { companyId, financialYear }: CaTarget) =>
  caRequest<CaReviewDetail>(token, `/companies/${companyId}/ca-review?${new URLSearchParams({ financialYear })}`, "Could not load this filing");

export interface ApprovedFiling {
  filingId: string;
  revision: number;
  status: "ready_for_filing";
  snapshot: CaSnapshot;
}

export const fetchApprovedFiling = (token: string, { companyId, financialYear }: CaTarget) =>
  caRequest<ApprovedFiling>(token, `/companies/${companyId}/approved-filing-snapshot?${new URLSearchParams({ financialYear })}`, "Could not load the approved filing");

export const approveCaFiling = (token: string, { companyId, financialYear }: CaTarget, expectedRevision: number) =>
  caRequest(token, `/companies/${companyId}/ca-final-approve-all`, "Could not approve this filing",
    { financialYear, expectedRevision, datasetConfirmed: true });

export const returnCaFiling = (token: string, { companyId, financialYear }: CaTarget, remarks: string) =>
  caRequest(token, `/companies/${companyId}/ca-return-for-correction`, "Could not return this filing", { financialYear, remarks });
