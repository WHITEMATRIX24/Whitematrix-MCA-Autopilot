import { describe, expect, it } from "vitest";
import { classifyDocumentContent } from "../src/pipeline/documentClassifier.js";

describe("Phase 2 — Content-Based Multi-Label Document Classifier", () => {
  it("classifies a renamed combined Annual Report PDF into multiple labels", () => {
    const result = classifyDocumentContent({
      fileType: "pdf",
      usedOcr: false,
      text: `
        Balance Sheet as at 31 March 2026
        Equity and Liabilities | Share Capital | Revenue from Operations
        Independent Auditor's Report
        Basis for Opinion | Report on Other Legal and Regulatory Requirements | UDIN
        Board's Report | Directors' Responsibility Statement | Conservation of Energy
      `,
    });

    expect(result.detectedFormat).toBe("digital_pdf");
    expect(result.labels).toContain("financial_statement");
    expect(result.labels).toContain("auditor_report");
    expect(result.labels).toContain("board_report");
    expect(result.requiresManualConfirmation).toBe(false);
  });

  it("tags OCR-processed PDFs as scanned_pdf", () => {
    const result = classifyDocumentContent({
      fileType: "pdf",
      usedOcr: true,
      text: "Independent Auditor's Report. Basis for Opinion. Section 143(3) UDIN 26000000",
    });

    expect(result.detectedFormat).toBe("scanned_pdf");
    expect(result.primaryType).toBe("auditor_report");
  });

  it("classifies Excel trial balance using worksheet names and content", () => {
    const result = classifyDocumentContent({
      fileType: "xlsx",
      sheetNames: ["Trial Balance", "Depreciation Schedule"],
      text: "Opening Balance | Debit | Credit | Closing Balance | Gross Block",
    });

    expect(result.detectedFormat).toBe("xlsx");
    expect(result.primaryType).toBe("trial_balance");
    expect(result.labels).toContain("trial_balance_schedule");
  });

  it("flags unrecognizable or blank documents for manual confirmation", () => {
    const blank = classifyDocumentContent({ fileType: "pdf", text: "   " });
    expect(blank.primaryType).toBe("unclassified");
    expect(blank.requiresManualConfirmation).toBe(true);

    const unknown = classifyDocumentContent({
      fileType: "jpg",
      text: "Random office receipt thank you for your purchase today.",
    });
    expect(unknown.primaryType).toBe("unclassified");
    expect(unknown.requiresManualConfirmation).toBe(true);
  });
});
