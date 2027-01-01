import { describe, expect, it } from "vitest";
import {
  buildFieldMappingSnapshot,
  getVersionedFieldDefinitions,
} from "../src/services/aocMappingEngine.js";

describe("Phase 5 — Versioned 564-Field Mapping Engine & Cross-Document Reconciliation", () => {
  it("loads all 564 versioned AOC-4 field definitions with complete metadata", () => {
    const defs = getVersionedFieldDefinitions();
    expect(defs).toHaveLength(564);
    expect(new Set(defs.map((d) => d.id)).size).toBe(564);
    expect(defs.every((d) => d.formVersion === "v3-2025.07")).toBe(true);
    expect(defs.every((d) => Boolean(d.section && d.label && d.dataType && d.controlType))).toBe(true);
  });

  it("preserves conflicts instead of silently choosing higher AI confidence", () => {
    const snap = buildFieldMappingSnapshot({
      financialYear: "2025-26",
      hasCompletedExtraction: true,
      candidates: [
        {
          inventoryId: 58,
          fieldKey: "membershipNumber",
          value: "123456",
          sourceLocation: "BS!D51",
          method: "statement-v1",
          origin: "statement",
          confidence: 0.9,
        },
        {
          inventoryId: 58,
          fieldKey: "membershipNumber",
          value: "12345",
          sourceLocation: "Paragraph 414",
          method: "word-v1",
          origin: "ai_suggestion",
          confidence: 0.99,
        },
      ],
    });
    const member = snap.fields.find((f) => f.definition.id === 58)!;
    expect(member.status).toBe("conflicting_information");
    expect(member.hasConflict).toBe(true);
    expect(member.selectedValue).toBeNull();
    expect(member.candidates).toHaveLength(2);
    expect(snap.conflictCount).toBe(1);
  });

  it("flags OCR numerical mismatch against structured Excel evidence without auto-correcting", () => {
    const snap = buildFieldMappingSnapshot({
      financialYear: "2025-26",
      hasCompletedExtraction: true,
      candidates: [
        {
          inventoryId: 106,
          fieldKey: "totalAssets",
          value: "1250000.50",
          sourceLocation: "BS!C12",
          method: "statement-v1",
          financialPeriod: "2025-26",
          unit: "inr",
          origin: "statement",
        },
        {
          inventoryId: 106,
          fieldKey: "totalAssets",
          value: "12560000.50",
          sourceLocation: "Scan page 2",
          method: "tesseract_ocr",
          financialPeriod: "2025-26",
          unit: "inr",
          origin: "ocr",
        },
      ],
    });
    const assets = snap.fields.find((f) => f.definition.id === 106)!;
    expect(assets.status).toBe("conflicting_information");
    expect(assets.ocrNumericAnomaly).toBe(true);
    expect(assets.warnings.some((w) => /OCR value disagrees/i.test(w))).toBe(true);
    expect(snap.ocrAnomalyCount).toBe(1);
  });

  it("keeps single-source OCR numeric values in awaiting_review and never auto-verifies", () => {
    const snap = buildFieldMappingSnapshot({
      financialYear: "2025-26",
      hasCompletedExtraction: true,
      candidates: [
        {
          inventoryId: 106,
          fieldKey: "totalAssets",
          value: "4500000",
          sourceLocation: "Scan page 1",
          method: "tesseract_ocr",
          financialPeriod: "2025-26",
          unit: "inr",
          origin: "ocr",
        },
      ],
    });
    const assets = snap.fields.find((f) => f.definition.id === 106)!;
    expect(assets.status).toBe("awaiting_review");
    expect(assets.ocrReviewRequired).toBe(true);
    expect(assets.warnings.some((w) => /OCR-only/i.test(w))).toBe(true);
  });

  it("blocks prior-year financial candidates from leaking into current-year slots", () => {
    const snap = buildFieldMappingSnapshot({
      financialYear: "2025-26",
      hasCompletedExtraction: true,
      candidates: [
        {
          inventoryId: 348,
          fieldKey: "profitBeforeTax",
          value: "1000000",
          sourceLocation: "PL!B18",
          method: "statement-v1",
          financialPeriod: "2024-25",
          unit: "inr",
          origin: "statement",
        },
      ],
    });
    const pbt = snap.fields.find((f) => f.definition.id === 348)!;
    expect(pbt.status).toBe("calculated");
    expect(pbt.rejectedPriorYearCount).toBe(1);
    expect(pbt.selectedValue).toBeNull();
    expect(snap.priorYearRejectedCount).toBe(1);
  });

  it("normalizes Indian units (lakhs vs INR) cleanly so equivalent values do not false-conflict", () => {
    const snap = buildFieldMappingSnapshot({
      financialYear: "2025-26",
      hasCompletedExtraction: true,
      candidates: [
        {
          inventoryId: 106,
          fieldKey: "totalAssets",
          value: "125",
          sourceLocation: "BS!C3",
          method: "statement-v1",
          financialPeriod: "2025-26",
          unit: "lakhs",
          origin: "statement",
        },
        {
          inventoryId: 106,
          fieldKey: "totalAssets",
          value: "12500000.00",
          sourceLocation: "PDF page 1",
          method: "pdf_text",
          financialPeriod: "2025-26",
          unit: "inr",
          origin: "deterministic",
        },
      ],
    });
    const assets = snap.fields.find((f) => f.definition.id === 106)!;
    expect(assets.hasConflict).toBe(false);
    expect(assets.status).toBe("extracted");
  });

  it("preserves explicit zero vs missing and tracks confirmed N/A fields", () => {
    const snap = buildFieldMappingSnapshot({
      financialYear: "2025-26",
      hasCompletedExtraction: true,
      confirmedNotApplicableIds: [397],
      candidates: [
        {
          inventoryId: 171,
          fieldKey: "inventory171",
          value: "0",
          sourceLocation: "Paragraph 24",
          method: "word-v1",
          origin: "word",
        },
      ],
    });
    expect(snap.fields.find((f) => f.definition.id === 171)?.selectedValue).toBe("0");
    expect(snap.fields.find((f) => f.definition.id === 397)?.status).toBe("not_applicable_confirmed");
    expect(snap.fields.find((f) => f.definition.id === 106)?.status).toBe("calculated");
    expect(snap.fields.find((f) => f.definition.id === 321)?.status).toBe("missing_information");
  });
});
