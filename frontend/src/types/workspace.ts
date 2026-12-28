import type {
  FormType,
  ReviewStatus,
  ValidationStatus,
} from "@mca-autopilot/schemas";

export type AppScreen =
  | "dashboard"
  | "master"
  | "documents"
  | "extraction"
  | "facts";

export type DataMode = "demo" | "live";

export type ExtractionCategory =
  | "Company Information"
  | "Director Information"
  | "Appointment Details"
  | "Resolution Details"
  | "Dates & Identifiers";

export type DocumentProcessingStatus =
  | "uploaded"
  | "scanning"
  | "queued"
  | "extracting"
  | "awaiting_review"
  | "verified"
  | "failed";

export interface CompanyRecord {
  id: string;
  name: string;
  cin: string;
  pan?: string;
  companyType: string;
  archivedAt: string | null;
}

export interface DocumentPagePreview {
  pageNumber: number;
  heading: string;
  lines: string[];
  /** Optional bounding/highlight text matched by extracted fields */
  highlights: Record<string, string>;
}

export interface DocumentRecord {
  id: string;
  companyId: string;
  filename: string;
  fileType: "pdf" | "jpg" | "png" | "docx" | "xlsx" | "csv";
  docType: string;
  fileSizeBytes: number;
  pageCount: number;
  scanStatus: "pending" | "clean" | "infected";
  processingStatus: DocumentProcessingStatus;
  uploadedAt: string;
  uploadedBy: string;
  objectUrl?: string;
  pages: DocumentPagePreview[];
}

export interface CandidateEvidence {
  id: string;
  documentId: string;
  documentName: string;
  pageNumber: number;
  extractedValue: string;
  evidenceSnippet: string;
  confidenceScore: number;
  status: "pending" | "selected" | "superseded" | "rejected";
}

export interface ExtractionFieldItem {
  id: string;
  filingId: string;
  formType: FormType;
  fieldKey: string;
  fieldLabel: string;
  category: ExtractionCategory;
  extractedValue: string | null;
  verifiedValue: string | null;
  sourceDocumentId: string | null;
  sourceDocumentName: string | null;
  pageNumber: number | null;
  evidenceSnippet: string | null;
  confidenceScore: number | null;
  validationStatus: ValidationStatus;
  validationMessage: string | null;
  reviewStatus: ReviewStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  candidates: CandidateEvidence[];
}

export interface FactVersionEntry {
  version: number;
  approvedValue: string;
  sourceDocumentName: string;
  sourcePage: number | null;
  reviewedBy: string;
  verifiedAt: string;
  isCurrent: boolean;
}

export interface VerifiedCompanyFact {
  id: string;
  companyId: string;
  factKey: string;
  fieldLabel: string;
  approvedValue: string;
  financialYear: string | null;
  version: number;
  sourceDocumentName: string;
  sourcePage: number | null;
  reviewedBy: string;
  verifiedAt: string;
  history: FactVersionEntry[];
}

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  target: string;
  status: "info" | "success" | "warning" | "error";
}

export type ReviewFilter = "all" | "pending" | "conflict" | "verified";
