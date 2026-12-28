import { expect,it } from "vitest";
import { getFormMapping, validateFormPayload } from "@mca-autopilot/schemas";
import { forFiling } from "../src/pipeline/annualExtraction.js";
import { extractDocumentCandidates } from "../src/pipeline/documentExtractor.js";

const extract = (text:string) => forFiling(extractDocumentCandidates([{pageNumber:3,method:"pdf_text",text}]),
  getFormMapping("AOC-4"),"2025-26");
it("maps explicit AOC-4 answers and validates approval evidence",()=>{
  const {candidates} = extract([
    "CIN: U72900MH2020PTC000001","Company name: Test Private Limited","Financial year: 2025/2026",
    "Financial year start: 01/04/2025","Financial year end: 31/03/2026","SRN of ADT-1: a12345678",
    "Financial statements approval date: 01/06/2026","Number of auditors: 2",
    "Consolidated financial statements required: NO","Subsidiary, associate or joint venture: No",
    "Related-party transactions: Yes","CSR applicability: None","Nature of financial statements: Adopted",
    "AGM held: Yes","AGM date: 10/08/2026","Turnover: INR 1,23,456.25","Company class: Other"
  ].join("\n"));
  expect(candidates.every(c=>c.sourcePage===3 && c.evidenceSnippet && c.confidenceScore>0)).toBe(true);
  const data=Object.fromEntries(candidates.map(c=>[c.fieldKey,c.extractedValue]));
  expect(data).toMatchObject({adt1Srn:"A12345678",auditorCount:"2",turnover:"123456.25",boardApprovalDate:"2026-06-01"});
  expect(data.companyClass).toBeUndefined();
  expect(validateFormPayload("AOC-4",data).issues).toEqual([]);
  expect(validateFormPayload("AOC-4",{...data,boardApprovalDate:"2026-10-01"}).isValid).toBe(false);
});
it("withholds mismatched periods and ambiguous answers",()=>{
  expect(()=>extract("Financial year: 2024-25")).toThrow(/financial year/i);
  expect(()=>extract("Financial year end: 31-03-2025")).toThrow(/year end/i);
  expect(extract("AGM held: Yes / No\nRelated-party transactions: Unknown").candidates).toEqual([]);
});

import { readCsv } from "../src/pipeline/table.js";
it.each(["MGT-7","MGT-7A"])("retains repeated %s meeting rows without assuming completeness",form=>{
  const mapping=getFormMapping(form);
  const input=readCsv(Buffer.from("Board meeting date,Attendance\n01/04/2025,5\n01/04/2025,6\n31/03/2026,3"));
  const result=forFiling(extractDocumentCandidates(input.pages),mapping);
  expect(result.docType).toBe("meeting_register");
  expect(result.candidates).toEqual([expect.objectContaining({
    fieldKey:"boardMeetingDates",extractedValue:"2025-04-01, 2025-04-01, 2026-03-31",
    section:expect.stringContaining(form==="MGT-7"?"IX-B":"XIII-B"),
  })]);
});
it("does not mix companies",()=>{
  const input=extractDocumentCandidates(readCsv(Buffer.from("CIN,U72900MH2020PTC000001")).pages);
  expect(()=>forFiling(input,getFormMapping("AOC-4"),"2025-26","U72900MH2020PTC000002")).toThrow(/CIN/);
});

const examples:Record<string,string> = {
  employeeBenefits:"32",
  depreciationExpense:"33",
  auditorPayments:"34",
  materialsConsumed:"35",
  stockPurchases:"36",
  inventoryChange:"37",
  managerialRemuneration:"38",
  insuranceExpense:"39",
  powerFuel:"40",

  totalAssets:"100",totalLiabilities:"60",totalEquity:"40",totalIncome:"85",totalExpenses:"55",taxExpense:"5",
  auditFees:"10",financeCosts:"5",otherExpenses:"40",auditorOpinion:"No qualification",employeeDisclosure:"None",directorDin:"00000099",serviceCode:"998313",
  cin:"U72900MH2020PTC000001",companyName:"Test Private Limited",registeredOffice:"Example Road",
  companyEmail:"test@example.test",financialYear:"2025-26",financialYearStart:"2025-04-01",financialYearEnd:"2026-03-31",
  agmHeld:"Yes",agmDate:"2026-05-01",agmDueDate:"2026-09-30",agmExtensionGranted:"Yes",
  extendedAgmDueDate:"2026-10-30",agmExtensionSrn:"T12345678",agmNotHeldReason:"No quorum",
  turnover:"1234",netWorth:"-120",profitAfterTax:"350",auditorName:"Example Firm",
  auditorFrn:"012345N",membershipNumber:"123456",adt1Srn:"A12345678",auditorCount:"1",boardApprovalDate:"2026-04-07",
  secretarialAuditApplicable:"Yes",cagTestAudit:"No",cagComments:"Yes",adoptedAtAdjournedAgm:"No",
  consolidatedRequired:"No",subsidiaryAssociateOrJointVenture:"Yes",relatedPartyTransactions:"Yes",
  csrApplicability:"None",statementNature:"Adopted",companyClass:"Other",hasShareCapital:"Yes",
  authorisedCapital:"1000",paidUpCapital:"500",filingBasis:"Revised",previousReturnSrn:"A12345678",
  boardMeetingCount:"1",memberMeetingCount:"1",committeeMeetingCount:"1",
  boardMeetingDates:"2025-07-01",memberMeetingDates:"2025-08-01",committeeMeetingDates:"2025-09-01",
};
it.each(["AOC-4","MGT-7","MGT-7A"])("maps each supported %s source label independently",form=>{
  const profile=getFormMapping(form);
  for (const field of profile.fields) {
    const value=examples[field.fieldKey];
    expect(value,field.fieldKey).toBeDefined();
    const source=extractDocumentCandidates([{text:field.fieldLabel+": "+value,pageNumber:2,method:"pdf_text"}]);
    expect(forFiling(source,profile).candidates.map(c=>[c.fieldKey,c.extractedValue]),field.fieldKey)
      .toEqual([[field.fieldKey,value]]);
    expect(validateFormPayload(form,{[field.fieldKey]:value},undefined,true).isValid,field.fieldKey).toBe(true);
  }
});
