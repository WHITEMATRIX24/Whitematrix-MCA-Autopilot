export const VALID_CIN = "U72900MH2020PTC000099";

export function baseValidCandidates() {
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
