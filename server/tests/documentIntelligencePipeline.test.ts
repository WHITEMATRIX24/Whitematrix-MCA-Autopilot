import { describe, expect, it } from "vitest";
import { classifyDocumentContent } from "../src/pipeline/documentClassifier.js";
import { extractDigitalPdfPages } from "../src/pipeline/ocrService.js";
import { detectAllowedFileType } from "../src/services/storageService.js";
import { runCrossDocumentIntelligence } from "../src/services/crossDocumentIntelligence.js";

describe("Intelligent Document Understanding & Cross-Document Pipeline", () => {
  it("identifies actual file format from magic bytes regardless of misleading extension", () => {
    const pdfBuf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n");
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const jpgBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
    const fakePdf = Buffer.from("not actually a pdf");

    expect(detectAllowedFileType(pdfBuf, "renamed_upload.bin")).toMatchObject({
      fileType: "pdf",
      extensionMismatch: true,
    });
    expect(detectAllowedFileType(pngBuf, "scan_no_ext")).toMatchObject({
      fileType: "png",
    });
    expect(detectAllowedFileType(jpgBuf, "photo.txt")).toMatchObject({
      fileType: "jpg",
      extensionMismatch: true,
    });
    expect(detectAllowedFileType(fakePdf, "disguised.pdf")).toBeNull();
  });

  it("rejects corrupted PDFs with a clear error message", async () => {
    await expect(
      extractDigitalPdfPages(Buffer.from("%PDF-1.4 corrupted garbage bytes")),
    ).rejects.toThrow(/corrupted or unreadable/i);
  });

  it("classifies all major AOC-4 categories, combined PDFs (mixed_pdf), and individual pages/worksheets", () => {
    const mixed = classifyDocumentContent({
      fileType: "pdf",
      text: [
        "Balance Sheet as at 31 March 2026 Equity and Liabilities Shareholders Funds",
        "Statement of Profit and Loss Revenue from Operations Profit before tax",
        "Independent Auditor's Report Basis for Opinion UDIN",
        "Board's Report Directors' Responsibility Statement Conservation of Energy",
        "Cash Flow Statement Operating Activities Investing Activities",
        "Fixed Assets Property, Plant and Equipment Gross Block Net Block",
      ].join("\n"),
      pages: [
        { pageNumber: 1, method: "pdf_text", text: "Balance Sheet as at 31 March 2026 Equity and Liabilities" },
        { pageNumber: 2, method: "pdf_text", text: "Statement of Profit and Loss Revenue from Operations" },
        { pageNumber: 3, method: "tesseract_ocr", text: "Independent Auditor's Report Basis for Opinion UDIN" },
        { pageNumber: 4, method: "pdf_text", text: "Cash Flow Statement Operating Activities Financing Activities" },
      ],
    });

    expect(mixed.detectedFormat).toBe("mixed_pdf");
    expect(mixed.categories).toEqual(
      expect.arrayContaining([
        "balance_sheet",
        "profit_and_loss",
        "auditor_report",
        "board_report",
        "cash_flow_statement",
        "fixed_asset_schedule",
      ]),
    );
    expect(mixed.segments).toHaveLength(4);
    expect(mixed.segments[0].primaryType).toBe("balance_sheet");
    expect(mixed.segments[1].primaryType).toBe("profit_and_loss");
    expect(mixed.segments[2].primaryType).toBe("auditor_report");
    expect(mixed.segments[3].primaryType).toBe("cash_flow_statement");
  });

  it("detects worksheet-level classifications across multi-sheet Excel workbooks", () => {
    const res = classifyDocumentContent({
      fileType: "xlsx",
      text: "Trial Balance Debit Credit Opening Balance",
      sheetNames: ["Balance Sheet", "P&L", "Trial Balance", "Tax Computation"],
      pages: [
        { pageNumber: 1, method: "office_text", text: "Equity and Liabilities Shareholders Funds" },
        { pageNumber: 2, method: "office_text", text: "Revenue from Operations Profit after tax" },
        { pageNumber: 3, method: "office_text", text: "Opening Balance Debit Credit" },
        { pageNumber: 4, method: "office_text", text: "Current Tax Deferred Tax Income Tax Computation" },
      ],
    });

    expect(res.segments.map((s) => s.kind)).toEqual([
      "worksheet",
      "worksheet",
      "worksheet",
      "worksheet",
    ]);
    expect(res.segments[0].primaryType).toBe("balance_sheet");
    expect(res.segments[1].primaryType).toBe("profit_and_loss");
    expect(res.segments[2].primaryType).toBe("trial_balance");
    expect(res.segments[3].primaryType).toBe("tax_calculation");
  });

  it("detects all 10 cross-document intelligence anomaly types without silently resolving conflicts", () => {
    const report = runCrossDocumentIntelligence({
      companyCin: "U72900MH2020PTC000099",
      financialYear: "2025-26",
      candidates: [
        // 1. CIN mismatch
        { fieldKey: "cin", value: "U99999KA2019PTC000001", sourceLocation: "PDF p1", method: "pdf_text" },
        // 2. CY/PY confusion (2024-25) & 3. Wrong FY (2022-23)
        { fieldKey: "turnover", value: "7000000", sourceLocation: "PL!B4", method: "statement-v1", financialPeriod: "2024-25" },
        { fieldKey: "turnover", value: "5000000", sourceLocation: "Old!C4", method: "statement-v1", financialPeriod: "2022-23" },
        // 4. Duplicate information
        { inventoryId: 102, fieldKey: "tradeReceivables", value: "250000", sourceDocumentId: "d1", sourceLocation: "BS!C8", method: "statement-v1" },
        { inventoryId: 102, fieldKey: "tradeReceivables", value: "250000", sourceDocumentId: "d1", sourceLocation: "BS!C8", method: "statement-v1" },
        // 5. Unit conversion mismatch (100000x lakhs vs INR)
        { inventoryId: 335, fieldKey: "employeeBenefits", value: "12", sourceLocation: "Note!C2", method: "statement-v1", unit: "inr" },
        { inventoryId: 335, fieldKey: "employeeBenefits", value: "1200000", sourceLocation: "PL!C6", method: "statement-v1", unit: "inr" },
        // 6. OCR numeric error
        { inventoryId: 329, fieldKey: "totalIncome", value: "1250000", sourceLocation: "PL!C4", method: "statement-v1", origin: "statement" },
        { inventoryId: 329, fieldKey: "totalIncome", value: "1256000", sourceLocation: "Scan p2", method: "tesseract_ocr", origin: "ocr" },
        // 7. EPS discrepancy
        { inventoryId: 356, fieldKey: "inventory356", value: "8.74", sourceLocation: "PL!E30", method: "statement-v1" },
        { inventoryId: 356, fieldKey: "inventory356", value: "9", sourceLocation: "AOC p12", method: "pdf_text" },
        // 8. Auditor FRN conflict
        { inventoryId: 47, fieldKey: "membershipNumber", value: "123456", sourceLocation: "BS!D51", method: "statement-v1" },
        { inventoryId: 47, fieldKey: "membershipNumber", value: "12345", sourceLocation: "Docx P414", method: "word-v1" },
        // 9. Conflicting amounts
        { inventoryId: 342, fieldKey: "otherExpenses", value: "400000", sourceLocation: "PL!C9", method: "statement-v1" },
        { inventoryId: 342, fieldKey: "otherExpenses", value: "420000", sourceLocation: "Note!C9", method: "statement-v1" },
        // 10. Balance Sheet imbalance (Assets 1000000 != Combined 950000)
        { inventoryId: 106, fieldKey: "totalAssets", value: "1000000", sourceLocation: "BS!C20", method: "statement-v1" },
        { inventoryId: 91, fieldKey: "combinedTotal", value: "950000", sourceLocation: "BS!C10", method: "statement-v1" },
      ],
    });

    const types = new Set(report.issues.map((i) => i.type));
    expect(types).toEqual(
      new Set([
        "cin_mismatch",
        "cy_py_confusion",
        "wrong_financial_year",
        "duplicate_information",
        "unit_conversion_mismatch",
        "ocr_numeric_error",
        "eps_discrepancy",
        "auditor_frn_conflict",
        "conflicting_amounts",
        "balance_sheet_imbalance",
      ]),
    );
    expect(report.blockingErrorCount).toBeGreaterThanOrEqual(6);
  });
});
