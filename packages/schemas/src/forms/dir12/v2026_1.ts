import { z } from "zod";
import type { FormMappingDefinition } from "../../types/filing.js";

/**
 * Provisional Pilot Profile: Form DIR-12 (Version 2026.1)
 * Particulars of appointment of directors and key managerial personnel and changes among them.
 * Attachments, OTP, CAPTCHA, DSC, and final submission always remain manualOnly.
 */

export const CIN_REGEX = /^[UL]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/;
export const DIN_REGEX = /^\d{8}$/;
export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const dir12ZodSchema = z.object({
  cin: z
    .string({ required_error: "CIN is required" })
    .trim()
    .regex(CIN_REGEX, "CIN must be a valid 21-character MCA Corporate Identity Number"),
  companyName: z
    .string({ required_error: "Company name is required" })
    .trim()
    .min(2, "Company name must be at least 2 characters"),
  eventType: z.enum(["Appointment", "Cessation", "Change in Designation"], {
    required_error: "Event type is required",
  }),
  din: z
    .string({ required_error: "DIN is required" })
    .trim()
    .regex(DIN_REGEX, "DIN must be an 8-digit numeric identifier"),
  directorName: z
    .string({ required_error: "Director full name is required" })
    .trim()
    .min(2, "Director full name is required"),
  designation: z.enum(
    [
      "Director",
      "Managing Director",
      "Whole-time Director",
      "Additional Director",
      "Nominee Director",
    ],
    { required_error: "Designation is required" },
  ),
  effectiveDate: z
    .string({ required_error: "Effective date is required" })
    .trim()
    .regex(ISO_DATE_REGEX, "Effective date must be in YYYY-MM-DD format"),
  directorEmail: z
    .string({ required_error: "Director email is required" })
    .trim()
    .email("Director email must be a valid email address"),
});

export type Dir12Payload = z.infer<typeof dir12ZodSchema>;

export const dir12JsonSchema: Record<string, unknown> = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "MCA Form DIR-12 (v2026.1)",
  type: "object",
  additionalProperties: false,
  required: [
    "cin",
    "companyName",
    "eventType",
    "din",
    "directorName",
    "designation",
    "effectiveDate",
    "directorEmail",
  ],
  properties: {
    cin: { type: "string", pattern: CIN_REGEX.source },
    companyName: { type: "string", minLength: 2 },
    eventType: {
      type: "string",
      enum: ["Appointment", "Cessation", "Change in Designation"],
    },
    din: { type: "string", pattern: DIN_REGEX.source },
    directorName: { type: "string", minLength: 2 },
    designation: {
      type: "string",
      enum: [
        "Director",
        "Managing Director",
        "Whole-time Director",
        "Additional Director",
        "Nominee Director",
      ],
    },
    effectiveDate: { type: "string", pattern: ISO_DATE_REGEX.source },
    directorEmail: { type: "string", format: "email" },
  },
};

export const dir12V2026_1: FormMappingDefinition = {
  formType: "DIR-12",
  formVersion: "2026.1",
  status: "pilot",
  title: "Form DIR-12 — Appointment / Change of Director or KMP",
  urlPattern: "*://*.mca.gov.in/*",
  defaultConfidenceThreshold: 0.85,
  requiredDocuments: [
    {
      docType: "board_resolution",
      label: "Board / General Meeting Resolution",
      requirementLevel: "suggested",
      isAdvisory: true,
      verificationStatus: "unverified_draft",
      conditionNote: "Advisory checklist item; verify applicability with CA partner.",
    },
    {
      docType: "dir2_consent",
      label: "Consent to Act as Director (DIR-2)",
      requirementLevel: "conditional",
      isAdvisory: true,
      verificationStatus: "unverified_draft",
      conditionNote: "Applicable for director appointment events.",
    },
  ],
  jsonSchema: dir12JsonSchema,
  fields: [
    {
      fieldKey: "cin",
      fieldLabel: "Corporate Identity Number (CIN)",
      section: "Company Details",
      inputType: "text",
      required: true,
      companyFactKey: "cin",
      confidenceThreshold: 0.95,
      normalization: ["trim", "uppercase"],
      selectors: ["input[name='cin']", "#cin", "input[data-field='cin']"],
    },
    {
      fieldKey: "companyName",
      fieldLabel: "Name of the Company",
      section: "Company Details",
      inputType: "text",
      required: true,
      companyFactKey: "company_name",
      confidenceThreshold: 0.9,
      normalization: ["trim", "collapseWhitespace"],
      selectors: ["input[name='companyName']", "#companyName", "input[data-field='companyName']"],
    },
    {
      fieldKey: "eventType",
      fieldLabel: "Purpose / Event Type",
      section: "Filing Purpose",
      inputType: "select",
      required: true,
      confidenceThreshold: 0.85,
      normalization: ["trim"],
      selectors: ["select[name='eventType']", "#eventType", "select[data-field='eventType']"],
    },
    {
      fieldKey: "din",
      fieldLabel: "Director Identification Number (DIN)",
      section: "Director Particulars",
      inputType: "text",
      required: true,
      confidenceThreshold: 0.95,
      normalization: ["trim", "digitsOnly"],
      selectors: ["input[name='din']", "#din", "input[data-field='din']"],
    },
    {
      fieldKey: "directorName",
      fieldLabel: "Full Name of Director",
      section: "Director Particulars",
      inputType: "text",
      required: true,
      confidenceThreshold: 0.85,
      normalization: ["trim", "collapseWhitespace"],
      selectors: ["input[name='directorName']", "#directorName", "input[data-field='directorName']"],
    },
    {
      fieldKey: "designation",
      fieldLabel: "Designation",
      section: "Director Particulars",
      inputType: "select",
      required: true,
      confidenceThreshold: 0.85,
      normalization: ["trim"],
      selectors: ["select[name='designation']", "#designation", "select[data-field='designation']"],
    },
    {
      fieldKey: "effectiveDate",
      fieldLabel: "Date of Appointment / Cessation",
      section: "Director Particulars",
      inputType: "date",
      required: true,
      confidenceThreshold: 0.9,
      normalization: ["trim"],
      selectors: [
        "input[name='effectiveDate']",
        "#effectiveDate",
        "input[data-field='effectiveDate']",
      ],
    },
    {
      fieldKey: "directorEmail",
      fieldLabel: "Director Email ID",
      section: "Director Particulars",
      inputType: "email",
      required: true,
      confidenceThreshold: 0.9,
      normalization: ["trim", "lowercase"],
      selectors: [
        "input[name='directorEmail']",
        "#directorEmail",
        "input[data-field='directorEmail']",
      ],
    },
    {
      fieldKey: "boardResolutionAttachment",
      fieldLabel: "Board Resolution / Consent Letter (DIR-2)",
      section: "Attachments & Signing",
      inputType: "file",
      required: false,
      selectors: [],
      manualOnly: true,
      helpText: "Must be attached manually by the CA before DSC signing and submission.",
    },
  ],
};
