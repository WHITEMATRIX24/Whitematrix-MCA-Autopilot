import type { DomFieldMapping } from "../types/filing.js";
export const labels: Record<string,string> = {
  cin:"CIN", companyName:"Company name", din:"DIN", directorName:"Director name",
  designation:"Designation", effectiveDate:"Effective date", directorEmail:"Director email",
  eventType:"Event type", llpin:"LLPIN", companyPan:"Company PAN", gstin:"GSTIN",
  companyEmail:"Company email", registeredOffice:"Registered office address",
  incorporationDate:"Date of incorporation", agmDate:"AGM date", boardMeetingDate:"Board meeting date",
  auditorName:"Auditor name", auditorFrn:"Auditor firm registration number",
  membershipNumber:"Auditor membership number", financialYear:"Financial year",
  authorisedCapital:"Authorised capital", paidUpCapital:"Paid-up capital",
  turnover:"Turnover", netWorth:"Net worth", profitAfterTax:"Profit after tax",
  srn:"Service request number", roc:"Registrar of Companies", resolutionDate:"Resolution date",
  allotmentDate:"Date of allotment", numberOfShares:"Number of shares", faceValue:"Face value",
};

// Review-only draft profiles. No portal selectors until independently verified.
export function reviewFields(form: string): DomFieldMapping[] {
  const common = ["cin","companyName","companyPan","companyEmail","registeredOffice","financialYear","agmDate","paidUpCapital","turnover","netWorth"];
  const extra = form === "AOC-4" ? ["auditorName","membershipNumber","auditorFrn","profitAfterTax","boardMeetingDate"]
    : ["incorporationDate","authorisedCapital","numberOfShares","faceValue","din","directorName","designation"];
  return [...common,...extra].map(fieldKey => ({
    fieldKey, fieldLabel:labels[fieldKey],section:"MCA / ROC",inputType:fieldKey.endsWith("Date")?"date":"text",
    required:false,selectors:[],normalization:["trim","collapseWhitespace"],
  }));
}
