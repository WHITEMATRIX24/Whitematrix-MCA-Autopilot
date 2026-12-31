import { describe, expect, it } from "vitest";
import {
  formatExactDecimal,
  parseExactDecimal,
  runValidationEngine,
} from "../src/services/validationEngine.js";
import { VALID_CIN, baseValidCandidates } from "./aocFixture.js";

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

  it("uses the filed declaration signatory and mapped service code in validation", () => {
    const candidate = (fieldKey: string, value: string, inventoryId?: number) => ({
      fieldKey, value, inventoryId, sourceLocation: "Filed AOC-4", method: "filed-v1",
    });
    const candidates = [
      ...baseValidCandidates().filter((row) =>
        !["directorDin", "serviceCode", "consolidatedRequired"].includes(row.fieldKey)),
      candidate("directorDin", "12345678"),
      candidate("directorDin", "87654321"),
      candidate("inventory393", "99821301", 393),
      candidate("inventory61", "No", 61),
    ];
    const params = {companyId: "c-1", companyCin: VALID_CIN, financialYear: "2025-26"};
    const withoutDeclaration = runValidationEngine({...params,candidates});
    expect(withoutDeclaration.issues.some((row) => row.ruleId === "STAT-DIR-001")).toBe(true);
    const report = runValidationEngine({
      ...params, candidates: [...candidates, candidate("inventory407", "12345678", 407)],
    });
    expect(report.issues.map((row) => row.ruleId)).not.toContain("STAT-DIR-001");
    expect(report.issues.map((row) => row.ruleId)).not.toContain("STAT-DISC-SERVICECODE");
    expect(report.issues.map((row) => row.ruleId)).not.toContain("STAT-COND-CONSOL");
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
