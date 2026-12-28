import { expect, it } from "vitest";
import { financialIssues } from "../src/services/checks.js";
const data = {
  totalAssets: "999999999999999999.99",
  totalEquity: "999999999999999999.98",
  totalLiabilities: "0.01",
  totalIncome: "100",
  totalExpenses: "99.99",
  taxExpense: "0.02",
  profitAfterTax: "-0.01",
  auditFees: "5",
  otherExpenses: "93.99",
  financeCosts: "1",
  turnover: "95",
};
it("preserves paise above Number precision, rejects missing values and reconciles expenses", () => {
  expect(financialIssues(data)).toEqual([]);
  expect(
    financialIssues({ ...data, totalAssets: "999999999999999999.98" }),
  ).toHaveLength(1);
  expect(
    financialIssues({ ...data, totalIncome: "101", otherExpenses: "93.98" }),
  ).toHaveLength(2);
  expect(financialIssues({ ...data, totalExpenses: "" })).toHaveLength(1);
});

it("checks additional expense lines without double counting audit fees",()=>{
 const expanded={...data,otherExpenses:"23.99",employeeBenefits:"50",depreciationExpense:"19",auditorPayments:"6"};
 expect(financialIssues(expanded)).toEqual([]);
 expect(financialIssues({...expanded,auditFees:"7"})).toHaveLength(1);
 expect(financialIssues({...expanded,employeeBenefits:"50.01"})).toHaveLength(1);
});
