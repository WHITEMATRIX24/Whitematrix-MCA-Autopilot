import { reviewFields } from "./documentFields.js";
import type { FormMappingDefinition } from "../types/filing.js";

/**
 * Extensible placeholder profiles for upcoming MCA forms.
 * Field mappings and document requirements remain advisory drafts until verified by CA/legal review.
 */

export const aoc4Placeholder: FormMappingDefinition = {
  formType: "AOC-4",
  formVersion: "placeholder-0.1",
  status: "placeholder",
  title: "Form AOC-4 — Filing of Financial Statements (Placeholder)",
  urlPattern: "*://*.mca.gov.in/*",
  defaultConfidenceThreshold: 0.85,
  requiredDocuments: [
    {
      docType: "financial_statement",
      label: "Audited Financial Statements (Balance Sheet & P&L)",
      requirementLevel: "suggested",
      isAdvisory: true,
      verificationStatus: "unverified_draft",
    },
    {
      docType: "auditor_report",
      label: "Independent Auditor's Report",
      requirementLevel: "suggested",
      isAdvisory: true,
      verificationStatus: "unverified_draft",
    },
  ],
  jsonSchema: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "MCA Form AOC-4 (Placeholder)",
    type: "object",
    properties: Object.fromEntries(reviewFields("AOC-4").map(f => [f.fieldKey, { type:"string", title:f.fieldLabel }])),
  },
  fields: reviewFields("AOC-4"),
};

export const mgt7Placeholder: FormMappingDefinition = {
  formType: "MGT-7",
  formVersion: "placeholder-0.1",
  status: "placeholder",
  title: "Form MGT-7 — Annual Return (Placeholder)",
  urlPattern: "*://*.mca.gov.in/*",
  defaultConfidenceThreshold: 0.85,
  requiredDocuments: [
    {
      docType: "shareholding_pattern",
      label: "Shareholding Pattern / Register of Members",
      requirementLevel: "suggested",
      isAdvisory: true,
      verificationStatus: "unverified_draft",
    },
    {
      docType: "agm_notice",
      label: "AGM Notice & Minutes",
      requirementLevel: "suggested",
      isAdvisory: true,
      verificationStatus: "unverified_draft",
    },
  ],
  jsonSchema: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "MCA Form MGT-7 (Placeholder)",
    type: "object",
    properties: Object.fromEntries(reviewFields("MGT-7").map(f => [f.fieldKey, { type:"string", title:f.fieldLabel }])),
  },
  fields: reviewFields("MGT-7"),
};

export const mgt7aPlaceholder: FormMappingDefinition = {
  formType: "MGT-7A",
  formVersion: "placeholder-0.1",
  status: "placeholder",
  title: "Form MGT-7A — Abridged Annual Return for OPC / Small Companies (Placeholder)",
  urlPattern: "*://*.mca.gov.in/*",
  defaultConfidenceThreshold: 0.85,
  requiredDocuments: [
    {
      docType: "shareholding_pattern",
      label: "Shareholding Pattern",
      requirementLevel: "suggested",
      isAdvisory: true,
      verificationStatus: "unverified_draft",
    },
  ],
  jsonSchema: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "MCA Form MGT-7A (Placeholder)",
    type: "object",
    properties: Object.fromEntries(reviewFields("MGT-7A").map(f => [f.fieldKey, { type:"string", title:f.fieldLabel }])),
  },
  fields: reviewFields("MGT-7A"),
};
