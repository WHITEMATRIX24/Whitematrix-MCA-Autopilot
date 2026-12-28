/** Shared domain & API DTOs aligned with PostgreSQL models and MCA Autopilot brief. */

export type UserRole = "admin" | "ca_partner" | "ca_associate" | "reviewer";

/** Extensible MCA form identifier; DIR-12 is the initial pilot profile. */
export type KnownFormType = "DIR-12" | "AOC-4" | "MGT-7" | "MGT-7A";
export type FormType = KnownFormType | (string & {});

export type FormProfileStatus = "pilot" | "placeholder" | "verified" | "manual_assisted";

export type FieldInputType = "text" | "select" | "date" | "email" | "radio" | "file";

export type ValidationStatus = "valid" | "missing" | "invalid" | "conflict" | "uncertain";

export type ReviewStatus = "pending" | "approved" | "edited" | "rejected";

export type DocumentRequirementLevel = "mandatory" | "conditional" | "suggested";

export type RequirementVerificationStatus = "unverified_draft" | "ca_verified";

export type NormalizationRule =
  | "trim"
  | "uppercase"
  | "lowercase"
  | "collapseWhitespace"
  | "digitsOnly";

export interface SourceReference {
  documentId: string;
  filename?: string;
  page: number | null;
  snippet?: string;
  sheet?: string;
  cell?: string;
}

export interface ConflictCandidateSummary {
  candidateId: string;
  documentId: string | null;
  filename?: string;
  sourcePage: number | null;
  extractedValue: string | null;
  confidenceScore: number | null;
}

export interface DocumentRequirement {
  docType: string;
  label: string;
  requirementLevel: DocumentRequirementLevel;
  /** True when checklist item is an advisory template pending firm/CA verification. */
  isAdvisory: boolean;
  verificationStatus: RequirementVerificationStatus;
  conditionNote?: string;
  when?: {field:string; equals:string};
}

export interface DomFieldMapping {
  fieldKey: string;
  fieldLabel: string;
  section: string;
  inputType: FieldInputType;
  required: boolean;
  /** Optional key in central `company_facts` repository for cross-filing reuse. */
  companyFactKey?: string;
  /** Configurable per-field minimum confidence (0..1) before flagging `uncertain`. */
  confidenceThreshold?: number;
  /** Deterministic normalization steps applied before comparison/validation. */
  normalization?: NormalizationRule[];
  /** Ordered fallback CSS selectors for the MCA V3 form DOM. */
  selectors: string[];
  /** True for attachments/DSC/CAPTCHA that must always remain manual. */
  manualOnly?: boolean;
  helpText?: string;
}

export interface FormMappingDefinition {
  formType: FormType;
  formVersion: string;
  status: FormProfileStatus;
  title: string;
  urlPattern: string;
  defaultConfidenceThreshold: number;
  requiredDocuments: DocumentRequirement[];
  jsonSchema: Record<string, unknown>;
  fields: DomFieldMapping[];
  financialYearRequired?: boolean;
  sources?: string[];
  manualSteps?: string[];
  linkedForms?: {formType: string; note?: string; when?: {field:string; equals:string}}[];
}

export interface ExtractedCandidateDto {
  id: string;
  filingId: string;
  documentId: string | null;
  fieldKey: string;
  extractedValue: string | null;
  confidenceScore: number | null;
  sourcePage: number | null;
  sourceReference: SourceReference | null;
  candidateStatus: "pending" | "selected" | "superseded" | "rejected";
}

export interface FilingFieldDto {
  id: string;
  filingId: string;
  fieldKey: string;
  fieldLabel: string;
  section: string;
  dataType: string;
  verifiedValue: string | null;
  selectedCandidateId: string | null;
  sourceCompanyFactId: string | null;
  validationStatus: ValidationStatus;
  validationMessage: string | null;
  conflictSummary: ConflictCandidateSummary[] | null;
  reviewStatus: ReviewStatus;
}

export interface ValidationIssue {
  fieldKey: string;
  status: ValidationStatus;
  message: string;
}

export interface ValidationResult {
  formType: FormType;
  formVersion: string;
  isValid: boolean;
  completenessScore: number;
  issues: ValidationIssue[];
}
