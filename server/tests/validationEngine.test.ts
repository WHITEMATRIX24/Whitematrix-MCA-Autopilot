import { describe, expect, it } from "vitest";
import {
  formatExactDecimal,
  parseExactDecimal,
  runValidationEngine,
} from "../src/services/validationEngine.js";

const VALID_CIN = "U72900MH2020PTC000099";

function baseValidCandidates() {
  return [
    { fieldKey: "cin", inventoryId: 1, value: VALID_CIN, sourceLocation: "PDF p1", method: "pdf_text", financialPeriod: "2025-26" },
    { fieldKey: "financialYear", inventoryId: 7, value: "2025-26", sourceLocation: "PDF p1", method: "pdf_text", financialPeriod: "2025-26" },
    { fieldKey: "financialYearStart", inventoryId: 7, value: "2025-04-01", sourceLocation: "PDF p1", method: "pdf_text", financialPeriod: "2025-26" },
    { fieldKey: "financialYearEnd", inventoryId: 8, value: "2026-03-31", sourceLocation: "PDF p1", method: "pdf_text", financialPeriod: "2025-26" },
    { fieldKey: "directorDin", value: "00000099", sourceLocation: "PDF p1", method: "pdf_text" },
    { fieldKey: "auditorName", inventoryId: 48, value: "Example Audit LLP", sourceLocation: "Word P2", method: "word-v1" },
    { fieldKey: "auditorOpinion", inventoryId: 414, value: "True and fair view.", sourceLocation: "Word P3", method: "word-v1" },
    { fieldKey: "employeeDisclosure", inventoryId: 551, value: "No qualifying employees.", sourceLocation: "Word P4", method: "word-v1" },
    { fieldKey: "serviceCode", value: "998313", sourceLocation: "PDF p1", method: "pdf_text" },
    { fieldKey: "boardMeetingCount", inventoryId: 475, value: "2", sourceLocation: "Word P5", method: "word-v1" },
    { fieldKey: "boardMeetingDates", value: "2025-06-01, 2025-11-07", sourceLocation: "Word P6", method: "word-v1" },
    { fieldKey: "consolidatedRequired", value: "No", sourceLocation: "PDF p1", method: "pdf_text" },
    { fieldKey: "relatedPartyTransactions", inventoryId: 397, value: "No", sourceLocation: "PDF p1", method: "pdf_text" },
    { fieldKey: "csrApplicability", inventoryId: 400, value: "None", sourceLocation: "PDF p1", method: "pdf_text" },
    { fieldKey: "agmExtensionGranted", inventoryId: 34, value: "No", sourceLocation: "PDF p1", method: "pdf_text" },
    // Balanced BS
    { fieldKey: "totalAssets", inventoryId: 106, value: "12500000.00", sourceLocation: "BS!C3", method: "statement-v1", financialPeriod: "2025-26", unit: "inr" },
    { fieldKey: "totalEquity", value: "5000000.00", sourceLocation: "BS!C4", method: "statement-v1", financialPeriod: "2025-26", unit: "inr" },
    { fieldKey: "totalLiabilities", value: "7500000.00", sourceLocation: "BS!C5", method: "statement-v1", financialPeriod: "2025-26", unit: "inr" },
    // Balanced P&L
    { fieldKey: "turnover", value: "8500000.00", sourceLocation: "PL!C3", method: "statement-v1", financialPeriod: "2025-26", unit: "inr" },
    { fieldKey: "otherIncome", value: "500000.00", sourceLocation: "PL!C4", method: "statement-v1", financialPeriod: "2025-26", unit: "inr" },
    { fieldKey: "totalIncome", inventoryId: 329, value: "9000000.00", sourceLocation: "PL!C5", method: "statement-v1", financialPeriod: "2025-26", unit: "inr" },
    { fieldKey: "totalExpenses", inventoryId: 343, value: "7000000.00", sourceLocation: "PL!C6", method: "statement-v1", financialPeriod: "2025-26", unit: "inr" },
    { fieldKey: "profitBeforeTax", inventoryId: 348, value: "2000000.00", sourceLocation: "PL!C7", method: "statement-v1", financialPeriod: "2025-26", unit: "inr" },
    { fieldKey: "currentTax", inventoryId: 349, value: "400000.00", sourceLocation: "PL!C8", method: "statement-v1", financialPeriod: "2025-26", unit: "inr" },
    { fieldKey: "deferredTax", inventoryId: 350, value: "100000.00", sourceLocation: "PL!C9", method: "statement-v1", financialPeriod: "2025-26", unit: "inr" },
    { fieldKey: "taxExpense", value: "500000.00", sourceLocation: "PL!C10", method: "statement-v1", financialPeriod: "2025-26", unit: "inr" },
    { fieldKey: "profitAfterTax", inventoryId: 355, value: "1500000.00", sourceLocation: "PL!C11", method: "statement-v1", financialPeriod: "2025-26", unit: "inr" },
    // Balanced Fixed Assets
    { fieldKey: "grossBlock", inventoryId: 193, value: "2000000.00", sourceLocation: "FA!C2", method: "statement-v1", financialPeriod: "2025-26", unit: "inr" },
    { fieldKey: "accumulatedDepreciation", inventoryId: 194, value: "500000.00", sourceLocation: "FA!C3", method: "statement-v1", financialPeriod: "2025-26", unit: "inr" },
    { fieldKey: "ppe", inventoryId: 92, value: "1500000.00", sourceLocation: "FA!C4", method: "statement-v1", financialPeriod: "2025-26", unit: "inr" },
    // Balanced Share Movement
    { fieldKey: "inventory197", inventoryId: 197, value: "100000", sourceLocation: "SH!C2", method: "statement-v1", financialPeriod: "2025-26" },
    { fieldKey: "inventory201", inventoryId: 201, value: "20000", sourceLocation: "SH!C3", method: "statement-v1", financialPeriod: "2025-26" },
    { fieldKey: "inventory250", inventoryId: 250, value: "5000", sourceLocation: "SH!C4", method: "statement-v1", financialPeriod: "2025-26" },
    { fieldKey: "inventory267", inventoryId: 267, value: "115000", sourceLocation: "SH!C5", method: "statement-v1", financialPeriod: "2025-26" },
  ];
}

describe("Phase 6 — Deterministic Financial & Statutory Validation Engine", () => {
  it("performs exact fixed-point Decimal arithmetic with zero floating-point drift", () => {
    const a = parseExactDecimal("0.1")!;
    const b = parseExactDecimal("0.2")!;
    expect(formatExactDecimal(a + b)).toBe("0.3");
    expect(formatExactDecimal(parseExactDecimal("₹ (1,25,000.50)")!)).toBe("-125000.5");
    expect(formatExactDecimal(parseExactDecimal("8.741")!)).toBe("8.741");
    expect(parseExactDecimal("-")).toBeNull();
  });

  it("approves a fully balanced, compliant AOC-4 dataset with zero blocking issues", () => {
    const report = runValidationEngine({
      companyId: "c-1",
      companyCin: VALID_CIN,
      financialYear: "2025-26",
      candidates: baseValidCandidates(),
      documents: [{ id: "d-1", fileType: "xlsx", processingStatus: "awaiting_review", scanStatus: "clean" }],
    });

    expect(report.approvalBlocked).toBe(false);
    expect(report.severityCounts.blocking_error).toBe(0);
    expect(report.severityCounts.missing_mandatory).toBe(0);
    expect(report.severityCounts.conflict).toBe(0);
    expect(report.severityCounts.conditional_required).toBe(0);
    expect(report.checksSummary.passedRuleIds).toEqual(
      expect.arrayContaining(["FIN-BS-001", "FIN-PL-002", "FIN-PL-004", "STAT-BM-002"]),
    );
    expect(report.checksSummary.notExecutedRules.some((r) => r.ruleId === "FIN-EPS-001")).toBe(true);
    expect(report.checksSummary.notExecutedRules.some((r) => r.ruleId === "STAT-AGM-002")).toBe(true);
    expect(report.aiNotice).toContain("deterministic");
  });

  it("catches BS imbalance, P&L/Tax/PAT errors, fixed asset mismatch, share movement mismatch, and TB imbalance", () => {
    const report = runValidationEngine({
      companyId: "c-1",
      companyCin: VALID_CIN,
      financialYear: "2025-26",
      candidates: [
        ...baseValidCandidates().filter(
          (c) =>
            !["totalAssets", "profitBeforeTax", "taxExpense", "profitAfterTax", "ppe", "inventory267"].includes(c.fieldKey),
        ),
        { fieldKey: "totalAssets", inventoryId: 106, value: "12600000.00", sourceLocation: "BS!C3", method: "statement-v1", financialPeriod: "2025-26" },
        { fieldKey: "profitBeforeTax", inventoryId: 348, value: "2100000.00", sourceLocation: "PL!C7", method: "statement-v1", financialPeriod: "2025-26" },
        { fieldKey: "taxExpense", value: "600000.00", sourceLocation: "PL!C10", method: "statement-v1", financialPeriod: "2025-26" },
        { fieldKey: "profitAfterTax", inventoryId: 355, value: "1400000.00", sourceLocation: "PL!C11", method: "statement-v1", financialPeriod: "2025-26" },
        { fieldKey: "ppe", inventoryId: 92, value: "1600000.00", sourceLocation: "FA!C4", method: "statement-v1", financialPeriod: "2025-26" },
        { fieldKey: "inventory267", inventoryId: 267, value: "120000", sourceLocation: "SH!C5", method: "statement-v1", financialPeriod: "2025-26" },
        { fieldKey: "auditFees", inventoryId: 337, value: "150000", sourceLocation: "PL!C15", method: "statement-v1", financialPeriod: "2025-26" },
        { fieldKey: "auditorPayments", value: "100000", sourceLocation: "PL!C16", method: "statement-v1", financialPeriod: "2025-26" },
        { fieldKey: "trialBalanceLine", value: "500000", rawValue: "Cash (debit)", sourceLocation: "TB!B2", method: "statement-v1", financialPeriod: "2025-26" },
        { fieldKey: "trialBalanceLine", value: "450000", rawValue: "Capital (credit)", sourceLocation: "TB!C2", method: "statement-v1", financialPeriod: "2025-26" },
      ],
    });

    const ids = new Set(report.issues.map((i) => i.ruleId));
    expect(report.approvalBlocked).toBe(true);
    expect(ids.has("FIN-BS-001")).toBe(true);
    expect(ids.has("FIN-PL-002")).toBe(true);
    expect(ids.has("FIN-PL-003")).toBe(true);
    expect(ids.has("FIN-PL-004")).toBe(true);
    expect(ids.has("FIN-PL-005")).toBe(true);
    expect(ids.has("FIN-FA-001")).toBe(true);
    expect(ids.has("FIN-BS-005-EQ")).toBe(true);
    expect(ids.has("FIN-TB-001")).toBe(true);
    expect(report.issues.find((i) => i.ruleId === "FIN-BS-001")?.difference).toBe("100000");
  });

  it("treats ₹0.50 rounding delta as warning and ₹1.50 as blocking_error", () => {
    const warnRep = runValidationEngine({
      companyId: "c-1",
      companyCin: VALID_CIN,
      financialYear: "2025-26",
      candidates: [
        ...baseValidCandidates().filter((c) => c.fieldKey !== "totalAssets"),
        { fieldKey: "totalAssets", inventoryId: 106, value: "12500000.50", sourceLocation: "BS!C3", method: "statement-v1", financialPeriod: "2025-26" },
      ],
    });
    expect(warnRep.issues.find((i) => i.ruleId === "FIN-BS-001")?.severity).toBe("warning");
    expect(warnRep.approvalBlocked).toBe(false);

    const errRep = runValidationEngine({
      companyId: "c-1",
      companyCin: VALID_CIN,
      financialYear: "2025-26",
      candidates: [
        ...baseValidCandidates().filter((c) => c.fieldKey !== "totalAssets"),
        { fieldKey: "totalAssets", inventoryId: 106, value: "12500001.50", sourceLocation: "BS!C3", method: "statement-v1", financialPeriod: "2025-26" },
      ],
    });
    expect(errRep.issues.find((i) => i.ruleId === "FIN-BS-001")?.severity).toBe("blocking_error");
    expect(errRep.approvalBlocked).toBe(true);
  });

  it("flags statutory failures, conditional requirements, FRN conflicts, and never assumes unanswered conditionals are No", () => {
    const report = runValidationEngine({
      companyId: "c-1",
      companyCin: "INVALID_CIN",
      financialYear: "2025-26",
      candidates: [
        { fieldKey: "directorDin", value: "123", sourceLocation: "PDF p1", method: "pdf_text" },
        { fieldKey: "boardMeetingCount", inventoryId: 475, value: "2", sourceLocation: "Word P5", method: "word-v1" },
        { fieldKey: "boardMeetingDates", value: "2024-05-01, 2025-06-01", sourceLocation: "Word P6", method: "word-v1" },
        { fieldKey: "relatedPartyTransactions", inventoryId: 397, value: "Yes", sourceLocation: "PDF p1", method: "pdf_text" },
        { fieldKey: "membershipNumber", inventoryId: 47, value: "123456", sourceLocation: "BS!D51", method: "statement-v1" },
        { fieldKey: "membershipNumber", inventoryId: 47, value: "12345", sourceLocation: "Docx P414", method: "word-v1" },
        { fieldKey: "totalIncome", inventoryId: 329, value: "100000", sourceLocation: "PL!C4", method: "statement-v1" },
        { fieldKey: "totalIncome", inventoryId: 329, value: "105000", sourceLocation: "Scan p2", method: "tesseract_ocr", origin: "ocr" },
      ],
    });

    expect(report.approvalBlocked).toBe(true);
    expect(report.issues.some((i) => i.ruleId === "STAT-ID-001" && i.severity === "blocking_error")).toBe(true);
    expect(report.issues.some((i) => i.ruleId === "STAT-DIR-002" && i.severity === "blocking_error")).toBe(true);
    expect(report.issues.some((i) => i.ruleId === "STAT-BM-002" && i.severity === "blocking_error")).toBe(true);
    expect(report.checksSummary.notExecutedRules.some((r) => r.ruleId === "STAT-AGM-002")).toBe(true);
    expect(report.issues.some((i) => i.ruleId === "STAT-COND-RPT" && i.severity === "conditional_required" && i.ruleStatus === "pending_ca_confirmation")).toBe(true);
    expect(report.issues.some((i) => i.ruleId === "STAT-COND-CONSOL" && i.severity === "info" && i.ruleStatus === "pending_ca_confirmation")).toBe(true);
    expect(report.pendingTracking.hasAuditorFrnConflict).toBe(true);
    expect(report.pendingTracking.ocrNumericErrorCount).toBe(1);
    expect(report.pendingTracking.missingPublicDepositIds).toEqual([158, 159, 160, 161, 164]);
    expect(report.pendingTracking.missingOpeningPaidUpIds).toEqual([199, 273]);
    expect(report.pendingTracking.missingDirectorsKmpChangeIds).toEqual([534]);
  });
});
