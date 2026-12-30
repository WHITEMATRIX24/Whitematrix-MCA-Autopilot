import { describe, expect, it } from "vitest";
import {
  buildFieldMappingSnapshot,
  type MappingCandidateInput,
} from "../src/services/aocMappingEngine.js";
import { runValidationEngine } from "../src/services/validationEngine.js";
import { VALID_CIN, baseValidCandidates } from "./aocFixture.js";

const financialYear = "2025-26";
const base: MappingCandidateInput[] = baseValidCandidates();
const withAssets = (...values: string[]) => [
  ...base.filter((c) => c.fieldKey !== "totalAssets"),
  ...values.map((value, n) => ({
    fieldKey: "totalAssets", inventoryId: 106, value, sourceLocation: `BS!C${n}`,
    method: "statement-v1", financialPeriod: financialYear, unit: "inr",
  })),
];
const validate = (candidates: MappingCandidateInput[], values: Record<string, string>) =>
  runValidationEngine({
    companyId: "c-1", companyCin: VALID_CIN, financialYear, candidates, values,
    documents: [{ id: "d-1", fileType: "xlsx", processingStatus: "awaiting_review", scanStatus: "clean" }],
  });
const field = (candidates: MappingCandidateInput[], values: Record<string, string>, id: number) =>
  buildFieldMappingSnapshot({ financialYear, candidates, values, hasCompletedExtraction: true })
    .fields.find((f) => f.definition.id === id)!;

describe("reviewed corrections", () => {
  it.each(["totalAssets", "inventory106"])("validates the value saved under %s, not the extracted one", (key) => {
    const candidates = withAssets("900");
    expect(validate(candidates, {}).approvalBlocked).toBe(true);
    expect(validate(candidates, { [key]: "12500000" }).approvalBlocked).toBe(false);
  });

  it("still blocks when the correction itself does not reconcile", () => {
    const report = validate(base, { totalAssets: "900" });
    expect(report.issues.map((i) => i.ruleId)).toContain("FIN-BS-001");
  });

  it("resolves conflicting sources in validation and mapping", () => {
    const candidates = withAssets("12500000", "13700000");
    expect(validate(candidates, {}).severityCounts.conflict).toBe(1);
    expect(validate(candidates, { totalAssets: "12500000" }).severityCounts.conflict).toBe(0);
    expect(field(candidates, { totalAssets: "12500000" }, 106)).toMatchObject({
      status: "approved", selectedValue: "12500000", hasConflict: false,
    });
  });

  it("snapshots the correction and keeps the extracted values as evidence", () => {
    const result = field(withAssets("900"), { totalAssets: "100" }, 106);
    expect(result.selectedValue).toBe("100");
    expect(result.candidates.map((c) => c.value)).toEqual(["900"]);
  });

  it("snapshots a value entered for a field with no extraction", () => {
    expect(field([], { inventory106: "100" }, 106)).toMatchObject({ status: "approved", selectedValue: "100" });
  });

  it("treats a cleared value as missing", () => {
    expect(validate(base, { auditorName: "" }).severityCounts.missing_mandatory).toBeGreaterThan(0);
    expect(field(base, { auditorName: "" }, 48).selectedValue).toBeNull();
  });

  it("uses the later correction when two keys address one field", () => {
    expect(field(base, { inventory106: "1", totalAssets: "2" }, 106).selectedValue).toBe("2");
  });

  it("does not spread a correction across unrelated fields that share an extraction key", () => {
    const notes = [361, 368].map((inventoryId) => ({
      fieldKey: "foreignExchangeNote", inventoryId, value: String(inventoryId),
      sourceLocation: `P${inventoryId}`, method: "word-v1", financialPeriod: financialYear,
    }));
    expect(field(notes, { foreignExchangeNote: "5" }, 361).selectedValue).toBe("361");
    expect(field(notes, { inventory368: "5" }, 368).selectedValue).toBe("5");
    expect(field(notes, { inventory368: "5" }, 361).selectedValue).toBe("361");
  });

  it("cannot hide a document from another company or year", () => {
    const wrong = [
      ...base,
      { ...base[0], value: "U72900MH2020PTC000088", sourceLocation: "Other PDF" },
      { ...withAssets("5").at(-1)!, financialPeriod: "2023-24" },
    ];
    const ids = validate(wrong, { cin: VALID_CIN, totalAssets: "12500000" }).issues.map((i) => i.ruleId);
    expect(ids).toEqual(expect.arrayContaining(["STAT-XDOC-CIN_MISMATCH", "STAT-XDOC-WRONG_FINANCIAL_YEAR"]));
  });
});
