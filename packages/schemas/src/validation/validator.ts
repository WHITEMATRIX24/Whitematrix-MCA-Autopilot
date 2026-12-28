import { annualProfile } from "../forms/annual.js";
import type { z } from "zod";
import type {
  FormMappingDefinition,
  FormType,
  NormalizationRule,
  ValidationIssue,
  ValidationResult,
} from "../types/filing.js";
import { dir12V2026_1, dir12ZodSchema } from "../forms/dir12/v2026_1.js";
import {
  aoc4Placeholder,
  mgt7Placeholder,
  mgt7aPlaceholder,
} from "../forms/placeholders.js";

interface RegisteredFormProfile {
  definition: FormMappingDefinition;
  zodSchema?: z.ZodTypeAny;
  fieldSchema?: z.ZodTypeAny;
}

const PROFILE_REGISTRY: RegisteredFormProfile[] = [
  { definition: dir12V2026_1, zodSchema: dir12ZodSchema },
  annualProfile("AOC-4"),
  annualProfile("MGT-7"),
  annualProfile("MGT-7A"),
  { definition: aoc4Placeholder },
  { definition: mgt7Placeholder },
  { definition: mgt7aPlaceholder },
];

export function listFormProfiles(): FormMappingDefinition[] {
  return PROFILE_REGISTRY.filter(entry => entry.definition.status !== "placeholder").map(entry => entry.definition);
}

export function listSupportedForms(): FormType[] {
  return Array.from(new Set(PROFILE_REGISTRY.map((entry) => entry.definition.formType)));
}

export function getFormMapping(
  formType: FormType,
  formVersion?: string,
): FormMappingDefinition {
  const match = PROFILE_REGISTRY.find(
    (entry) =>
      entry.definition.formType === formType &&
      (formVersion ? entry.definition.formVersion === formVersion : true),
  );
  if (!match) {
    throw new Error(
      `Unsupported MCA form profile: ${formType}${formVersion ? `@${formVersion}` : ""}`,
    );
  }
  return match.definition;
}

export function normalizeValue(
  rawValue: string,
  rules: NormalizationRule[] = ["trim"],
): string {
  let value = rawValue;
  for (const rule of rules) {
    switch (rule) {
      case "trim":
        value = value.trim();
        break;
      case "uppercase":
        value = value.toUpperCase();
        break;
      case "lowercase":
        value = value.toLowerCase();
        break;
      case "collapseWhitespace":
        value = value.replace(/\s+/g, " ");
        break;
      case "digitsOnly":
        value = value.replace(/\D+/g, "");
        break;
    }
  }
  return value;
}

export function normalizeFormPayload(
  mapping: FormMappingDefinition,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const normalized: Record<string, unknown> = { ...payload };
  for (const field of mapping.fields) {
    const val = normalized[field.fieldKey];
    if (typeof val === "string" && field.normalization && field.normalization.length > 0) {
      normalized[field.fieldKey] = normalizeValue(val, field.normalization);
    }
  }
  return normalized;
}

export function isConfidenceUncertain(
  mapping: FormMappingDefinition,
  fieldKey: string,
  confidenceScore: number | null | undefined,
): boolean {
  if (confidenceScore === null || confidenceScore === undefined) {
    return true;
  }
  const field = mapping.fields.find((f) => f.fieldKey === fieldKey);
  const threshold = field?.confidenceThreshold ?? mapping.defaultConfidenceThreshold;
  return confidenceScore < threshold;
}

/**
 * Deterministic validation engine (completely separate from AI interpretation).
 * Applies per-field normalization, checks required fields and strict regex/enum formats,
 * and computes completeness score.
 */
export function validateFormPayload(
  formType: FormType,
  payload: Record<string, unknown>,
  formVersion?: string,
  partial = false,
): ValidationResult {
  const entry = PROFILE_REGISTRY.find(
    (item) =>
      item.definition.formType === formType &&
      (formVersion ? item.definition.formVersion === formVersion : true),
  );
  if (!entry) {
    throw new Error(
      `Unsupported MCA form profile: ${formType}${formVersion ? `@${formVersion}` : ""}`,
    );
  }

  const { definition, zodSchema } = entry;

  if (definition.status === "placeholder" || !zodSchema) {
    return {
      formType: definition.formType,
      formVersion: definition.formVersion,
      isValid: false,
      completenessScore: 0,
      issues: [
        {
          fieldKey: "_form",
          status: "invalid",
          message: `Form profile ${definition.formType}@${definition.formVersion} is a placeholder pending verified mappings.`,
        },
      ],
    };
  }

  const normalizedPayload = normalizeFormPayload(definition, payload);
  const requiredFields = definition.fields.filter((f) => f.required && !f.manualOnly);

  const parsed = (partial && entry.fieldSchema ? entry.fieldSchema : zodSchema).safeParse(normalizedPayload);
  const issues: ValidationIssue[] = [];
  const erroredKeys = new Set<string>();

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "unknown");
      erroredKeys.add(key);
      const rawVal = normalizedPayload[key];
      const isMissing =
        rawVal === undefined || rawVal === null || String(rawVal).trim() === "";

      issues.push({
        fieldKey: key,
        status: isMissing ? "missing" : "invalid",
        message: issue.message,
      });
    }
  }

  const validRequiredCount = requiredFields.filter((f) => !erroredKeys.has(f.fieldKey)).length;
  const completenessScore =
    requiredFields.length === 0
      ? 100
      : Math.round((validRequiredCount / requiredFields.length) * 100);

  return {
    formType: definition.formType,
    formVersion: definition.formVersion,
    isValid: parsed.success,
    completenessScore,
    issues,
  };
}
