import type {
  CompanyRecord,
  DocumentRecord,
  ExtractionCategory,
  ExtractionFieldItem,
  VerifiedCompanyFact,
} from "../types/workspace.js";

export const API_BASE = (import.meta.env.VITE_API_BASE ?? "http://localhost:4000/api/v1").replace(/\/$/, "");
export const IS_OFFICE_MODE = import.meta.env.MODE !== "test" || import.meta.env.VITE_REQUIRE_LOGIN === "true" || !/^http:\/\/(localhost|127\.0\.0\.1):4000\/api\/v1$/.test(API_BASE);

export async function fetchOfficeToken(email: string, password: string): Promise<{ accessToken: string; role: string }> {
  if (!(API_BASE==="/api/v1" && window.location.hostname==="127.0.0.1") && !API_BASE.startsWith("https://") && !(import.meta.env.DEV && /^http:\/\/(localhost|127\.0\.0\.1):4000\/api\/v1$/.test(API_BASE))) throw new Error("Office sign-in requires an HTTPS API.");
  const res = await fetch(API_BASE + "/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.accessToken) throw new Error(data.error || "Unable to sign in.");
  return data;
}

export interface HealthStatusResponse {
  status: "ok" | "degraded";
  service: string;
  environment: string;
  database: "ok" | "error";
  supportedForms: string[];
  timestamp: string;
}

export interface ApiContractItem {
  endpoint: string;
  method: "GET" | "POST" | "PATCH";
  purpose: string;
  implemented: boolean;
}

export const BACKEND_API_CONTRACTS: ApiContractItem[] = [
  { endpoint: "/api/v1/health", method: "GET", purpose: "Server & PostgreSQL health", implemented: true },
  { endpoint: "/api/v1/auth/poc-token", method: "POST", purpose: "Dev/POC JWT token", implemented: true },
  { endpoint: "/api/v1/companies", method: "GET", purpose: "Authorized active companies", implemented: true },
  { endpoint: "/api/v1/companies", method: "POST", purpose: "Register new client company", implemented: true },
  { endpoint: "/api/v1/companies/:id", method: "PATCH", purpose: "Update client company details", implemented: true },
  { endpoint: "/api/v1/companies/:id/archive", method: "POST", purpose: "Archive client company (preserve history)", implemented: true },
  { endpoint: "/api/v1/companies/:id/documents", method: "GET", purpose: "List company documents & OCR status", implemented: true },
  { endpoint: "/api/v1/companies/:id/documents", method: "POST", purpose: "Upload PDF/JPG/PNG & enqueue OCR job", implemented: true },
  { endpoint: "/api/v1/companies/:id/documents/:docId/file", method: "GET", purpose: "Stream original uploaded document", implemented: true },
  { endpoint: "/api/v1/jobs/:jobId", method: "GET", purpose: "Poll async OCR/extraction job status", implemented: true },
  { endpoint: "/api/v1/companies/:id/extraction-review", method: "GET", purpose: "AOC-4 fields & competing candidates", implemented: true },
  { endpoint: "/api/v1/filings/:id/fields/:fieldKey/review", method: "POST", purpose: "Approve / correct / reject field", implemented: true },
  { endpoint: "/api/v1/filings/:id/fields/:fieldKey/promote", method: "POST", purpose: "Save approved field to company_facts", implemented: true },
  { endpoint: "/api/v1/companies/:id/facts", method: "GET", purpose: "Verified company facts & version history", implemented: true },
  { endpoint: "/api/v1/companies/:id/autofill/:formType", method: "GET", purpose: "Verified autofill payload for extension", implemented: true },
];

export async function fetchServerHealth(): Promise<HealthStatusResponse> {
  const res = await fetch(`${API_BASE}/health`);
  if (!res.ok) {
    throw new Error(`Health check failed (${res.status})`);
  }
  return (await res.json()) as HealthStatusResponse;
}

export async function fetchPocToken(): Promise<string> {
  if (IS_OFFICE_MODE) throw new Error("Office sign-in is required.");
  const res = await fetch(`${API_BASE}/auth/poc-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "ca_partner" }),
  });
  if (!res.ok) {
    throw new Error(`Auth failed (${res.status})`);
  }
  const data = (await res.json()) as { accessToken: string };
  return data.accessToken;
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
  const res = await fetch(`${API_BASE}/companies`, {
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
  const res = await fetch(`${API_BASE}/companies`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch companies (${res.status})`);
  }
  const data = (await res.json()) as { companies: CompanyRecord[] };
  return data.companies;
}

interface RawServerDocument {
  id: string;
  companyId: string;
  filename: string;
  fileType: "pdf" | "jpg" | "png" | "docx" | "xlsx" | "csv";
  docType: string;
  fileSizeBytes: number;
  pageCount: number | null;
  scanStatus: "pending" | "clean" | "infected";
  processingStatus: DocumentRecord["processingStatus"];
  uploadedAt: string;
  ocrMetadata?: {
    pages?: Array<{ pageNumber: number; text: string }>;
  } | null;
}

export async function fetchCompanyDocuments(
  token: string,
  companyId: string,year="",
): Promise<DocumentRecord[]> {
  const res = await fetch(`${API_BASE}/companies/${companyId}/documents?financialYear=${encodeURIComponent(year)}`, {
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
    fileSizeBytes: d.fileSizeBytes,
    pageCount: d.pageCount ?? 1,
    scanStatus: d.scanStatus,
    processingStatus: d.processingStatus,
    uploadedAt: d.uploadedAt,
    uploadedBy: "Authorized CA User",
    objectUrl: `${API_BASE}/companies/${d.companyId}/documents/${d.id}/file`,
    pages: (d.ocrMetadata?.pages ?? []).map((p) => ({
      pageNumber: p.pageNumber,
      heading: `${d.filename} — Page ${p.pageNumber}`,
      lines: [p.text],
      highlights: {},
    })),
  }));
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

  const res = await fetch(`${API_BASE}/companies/${companyId}/documents`, {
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
  const res = await fetch(`${API_BASE}/jobs/${jobId}`, {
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
  const res = await fetch(`${API_BASE}/companies/${companyId}/extraction-review?formType=${encodeURIComponent(formType)}&financialYear=${encodeURIComponent(financialYear)}`, {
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
  body: { action: "approve" | "correct" | "reject"; candidateId?: string; correctedValue?: string },
): Promise<void> {
  const res = await fetch(`${API_BASE}/filings/${filingId}/fields/${fieldKey}/review`, {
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
  const res = await fetch(`${API_BASE}/filings/${filingId}/fields/${fieldKey}/promote`, {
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
  const res = await fetch(`${API_BASE}/companies/${companyId}/facts`, {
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
      reviewedBy: row.verifiedBy?.fullName ?? "Authorized CA",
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
  const res = await fetch(`${API_BASE}/companies/${companyId}/documents/${documentId}`, {
    method:"DELETE", headers:{Authorization:"Bearer "+token},
  });
  if (!res.ok) throw new Error((await res.json().catch(()=>({}))).error ?? "Could not remove document.");
}

export async function requestAccount(fullName:string,email:string,password:string):Promise<string>{
  if (!(API_BASE==="/api/v1" && window.location.hostname==="127.0.0.1") && !API_BASE.startsWith("https://") && !(import.meta.env.DEV && /^http:\/\/(localhost|127\.0\.0\.1):4000\/api\/v1$/.test(API_BASE))) throw new Error("Registration requires HTTPS.");
  const res=await fetch(API_BASE+"/auth/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({fullName,email,password})});
  const data=await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(data.error || "Registration failed.");
  return data.message;
}

export async function listPendingUsers(token:string):Promise<{id:string;email:string;fullName:string}[]>{
 const r=await fetch(API_BASE+"/auth/pending-users",{headers:{Authorization:"Bearer "+token}});
 const d=await r.json();if(!r.ok)throw new Error(d.error||"Unable to load accounts.");return d.users;
}
export async function approvePendingUser(token:string,id:string){
 const r=await fetch(API_BASE+"/auth/pending-users/"+encodeURIComponent(id)+"/approve",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({verifiedFirmMember:true})});
 const d=await r.json();if(!r.ok)throw new Error(d.error||"Approval failed.");
}
