import { z } from "zod";
import { CIN_REGEX } from "./dir12/v2026_1.js";
import type { DocumentRequirement, DomFieldMapping, FormMappingDefinition } from "../types/filing.js";

const instructionRoot = "https://www.mca.gov.in/content/dam/mca/mca-forms-instruction-kit/";
const annualFaq = "https://www.mca.gov.in/content/mca/global/en/help-faq/annual-filing/";
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(value);
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0,10) === value;
}, "Enter a valid calendar date.");
const money = z.string().regex(/^-?\d{1,18}(?:\.\d{1,2})?$/, "Enter the amount in rupees without unit abbreviations.");
const capital = money.refine(value => !value.startsWith("-"), "Share capital cannot be negative.");
const yesNo = z.enum(["Yes", "No"]);
const srn = z.string().regex(/^[A-Z0-9]{8,20}$/, "Enter an MCA reference number and verify its status on MCA.");
const text = z.string().trim().min(1);

export function isFinancialYear(value: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  return !!match && String(Number(match[1])+1).slice(-2) === match[2];
}

const common = {
  cin: z.string().regex(CIN_REGEX), companyName: text, registeredOffice: text.optional(),
  companyEmail: z.string().email().optional(), financialYear: z.string().refine(isFinancialYear),
  financialYearStart: date, financialYearEnd: date, agmHeld: yesNo.optional(),
  agmDate: date.optional(), agmDueDate: date.optional(), agmExtensionGranted: yesNo.optional(),
  extendedAgmDueDate: date.optional(), agmExtensionSrn: srn.optional(),
  agmNotHeldReason: text.optional(), turnover: capital.optional(), netWorth: money.optional(),
};
const count = z.string().regex(/^\d{1,6}$/, "Enter a whole number.");
const meetingDates = z.string().transform(s=>s.split(",").map(v=>v.trim()))
  .pipe(z.array(date).min(1)).optional();
const accounts = {
  employeeBenefits: money.optional(),
  depreciationExpense: money.optional(),
  auditorPayments: money.optional(),
  materialsConsumed: money.optional(),
  stockPurchases: money.optional(),
  inventoryChange: money.optional(),
  managerialRemuneration: money.optional(),
  insuranceExpense: money.optional(),
  powerFuel: money.optional(),

  totalAssets:money.optional(),totalEquity:money.optional(),totalLiabilities:money.optional(),
  totalIncome:money.optional(),totalExpenses:money.optional(),taxExpense:money.optional(),
  financeCosts:money.optional(),auditFees:money.optional(),otherExpenses:money.optional(),
  auditorOpinion:text.optional(),employeeDisclosure:text.optional(),directorDin:z.string().regex(/^\d{8}$/).optional(),
  serviceCode:text.optional(),boardMeetingCount:count.optional(),boardMeetingDates:meetingDates,
  secretarialAuditApplicable:yesNo.optional(), cagTestAudit:yesNo.optional(),
  cagComments:yesNo.optional(), adoptedAtAdjournedAgm:yesNo.optional(),
  adt1Srn: srn.optional(), boardApprovalDate: date.optional(), auditorCount: count.optional(),
  ...common, profitAfterTax: money.optional(), auditorName: text.optional(),
  auditorFrn: text.optional(), membershipNumber: z.string().regex(/^\d{5,8}$/).optional(),
  consolidatedRequired: yesNo, subsidiaryAssociateOrJointVenture: yesNo, relatedPartyTransactions: yesNo,
  csrApplicability: z.enum(["Section 135","Unspent CSR amount","None"]),
  statementNature: z.enum(["Adopted","Provisional unadopted","Revised"]),
};
const annualReturn = {
  boardMeetingCount: count.optional(), boardMeetingDates: meetingDates,
  memberMeetingCount: count.optional(), memberMeetingDates: meetingDates,
  ...common, companyClass: z.enum(["OPC","Small company","Other"]),
  hasShareCapital: yesNo, authorisedCapital: capital.optional(), paidUpCapital: capital.optional(),
  filingBasis: z.enum(["Original","Revised"]), previousReturnSrn: srn.optional(),
};
const requiredCommon = ["cin","companyName","financialYear","financialYearStart","financialYearEnd"];
export const annualLabels: Record<string,string> = {
  employeeBenefits: "Employee benefits",
  depreciationExpense: "Depreciation and amortisation expense",
  auditorPayments: "Payments to auditors",
  materialsConsumed: "Materials consumed",
  stockPurchases: "Stock purchases",
  inventoryChange: "Change in inventories",
  managerialRemuneration: "Managerial remuneration",
  insuranceExpense: "Insurance expenses",
  powerFuel: "Power and fuel",

  totalAssets:"Total assets",totalEquity:"Total equity",totalLiabilities:"Total liabilities",
  totalIncome:"Total income",totalExpenses:"Total expenses before tax",taxExpense:"Tax expense",
  auditFees:"Audit fees",financeCosts:"Finance costs",otherExpenses:"Other expenses",
  auditorOpinion:"Auditor opinion",employeeDisclosure:"Employee disclosure",directorDin:"Director DIN",serviceCode:"Service code",
  secretarialAuditApplicable:"Secretarial audit applicable", cagTestAudit:"CAG supplementary or test audit conducted",
  cagComments:"CAG commented on or supplemented the audit report", adoptedAtAdjournedAgm:"Adopted in adjourned AGM",
  adt1Srn:"ADT-1 SRN", boardApprovalDate:"Financial statements approval date", auditorCount:"Number of auditors",
  boardMeetingCount:"Number of board meetings", boardMeetingDates:"Board meeting dates",
  memberMeetingCount:"Number of member meetings", memberMeetingDates:"Member meeting dates",
  committeeMeetingCount:"Number of committee meetings", committeeMeetingDates:"Committee meeting dates",
  cin:"CIN", companyName:"Company name", registeredOffice:"Registered office address",
  companyEmail:"Company email", financialYear:"Financial year", financialYearStart:"Financial year start",
  financialYearEnd:"Financial year end", agmHeld:"AGM held", agmDate:"AGM date", agmDueDate:"AGM due date",
  agmExtensionGranted:"AGM extension granted", extendedAgmDueDate:"Extended AGM due date",
  agmExtensionSrn:"GNL-1 SRN", agmNotHeldReason:"Reason AGM was not held", turnover:"Turnover",
  netWorth:"Net worth", profitAfterTax:"Profit after tax", auditorName:"Auditor name",
  auditorFrn:"Auditor firm registration number", membershipNumber:"Auditor membership number",
  consolidatedRequired:"Consolidated financial statements required", subsidiaryAssociateOrJointVenture:"Subsidiary, associate or joint venture",
  relatedPartyTransactions:"Related-party transactions", csrApplicability:"CSR applicability",
  statementNature:"Nature of financial statements", companyClass:"Company classification at year end",
  hasShareCapital:"Company has share capital", authorisedCapital:"Authorised share capital",
  paidUpCapital:"Paid-up share capital", filingBasis:"Type of annual filing", previousReturnSrn:"Previous annual return SRN",
};
const document = (docType: string, label: string, requirementLevel: DocumentRequirement["requirementLevel"], conditionNote?: string): DocumentRequirement =>
  ({docType,label,requirementLevel,conditionNote,isAdvisory:true,verificationStatus:"unverified_draft"});

function conditional(docType:string,label:string,field:keyof typeof accounts,equals="Yes"):DocumentRequirement {
  return {...document(docType,label,"conditional",annualLabels[field]+" = "+equals),when:{field,equals}};
}

// Missing and disputed values must never switch off a checklist requirement.
export function attachmentStatus(doc:DocumentRequirement,approved:Record<string,string|undefined>) {
  if (!doc.when) return doc.requirementLevel;
  const answer=approved[doc.when.field];
  if (answer!=="Yes" && answer!=="No") return "Check applicability";
  return answer===doc.when.equals ? "Required by reviewed answer" : "Condition not met";
}

export function annualProfile(formType: "AOC-4"|"MGT-7"|"MGT-7A") {
  const aoc = formType === "AOC-4";
  const required = [...requiredCommon,...(aoc
    ? ["consolidatedRequired","subsidiaryAssociateOrJointVenture","relatedPartyTransactions","csrApplicability","statementNature"]
    : ["companyClass","hasShareCapital","filingBasis"])];
  const shape = aoc ? accounts : formType === "MGT-7" ? {
    ...annualReturn, committeeMeetingCount:count.optional(), committeeMeetingDates:meetingDates,
  } : annualReturn;
  const sections:Record<string,string> = aoc ? {} : formType==="MGT-7" ?
    {member:"IX-A",board:"IX-B",committee:"IX-C"} : {member:"XIII-A",board:"XIII-B"};
  function section(key:string) {
    if(aoc && key.includes("Meeting"))return "Board report";
    if (key.includes("Meeting")) return sections[key.split("Meeting")[0]]+" · MCA meeting template";
    if (aoc && ["adt1Srn","auditorName","membershipNumber","auditorFrn","auditorCount"].includes(key))
      return "9 · Check ADT-1 and MCA auditor details";
    return "Annual filing";
  }
  const fields: DomFieldMapping[] = Object.keys(shape).map(fieldKey => ({
    fieldKey, fieldLabel:annualLabels[fieldKey], section:section(fieldKey), selectors:[],
    inputType: fieldKey.endsWith("Date") || ["financialYearStart","financialYearEnd"].includes(fieldKey) ? "date" : "text",
    required:required.includes(fieldKey), normalization:["trim"],
  }));
  const schema = z.object(shape).superRefine((parsed, ctx) => {
    const value:Record<string,string>=Object.fromEntries(Object.entries(parsed).filter((e):e is [string,string]=>typeof e[1]==="string"));
    const issue = (key:string,message:string) => ctx.addIssue({code:z.ZodIssueCode.custom,path:[key],message});
    if (value.financialYearStart! >= value.financialYearEnd!) issue("financialYearEnd","Year end must follow the start of the reporting period.");
    if (value.financialYear && value.financialYearEnd &&
        Number(value.financialYearEnd.slice(0,4)) !== Number(value.financialYear.slice(0,4))+1)
      issue("financialYearEnd","The end date must fall in the selected financial year’s ending calendar year.");
    if (value.agmHeld === "Yes" && !value.agmDate) issue("agmDate","Enter the AGM date.");
    if (value.agmExtensionGranted === "Yes" && !value.extendedAgmDueDate) issue("extendedAgmDueDate","Enter the extended due date.");
    if (value.extendedAgmDueDate && value.agmDueDate && value.extendedAgmDueDate <= value.agmDueDate)
      issue("extendedAgmDueDate","The extension must move the due date later.");
    if (value.agmHeld==="No" && value.agmDate) issue("agmDate","Resolve the conflict with AGM held.");
    if (value.agmExtensionGranted==="No" && (value.agmExtensionSrn || value.extendedAgmDueDate))
      issue("agmExtensionGranted","Resolve the conflicting extension details.");
    for (const key of ["agmDate","agmDueDate","boardApprovalDate"]) {
      if (value[key] && value[key] < value.financialYearEnd!) issue(key,"Check the date against the reporting period end.");
    }
    if (aoc && value.adoptedAtAdjournedAgm==="Yes" && value.agmHeld==="No")
      issue("adoptedAtAdjournedAgm","Resolve the conflicting AGM answers.");
    if (aoc && value.boardApprovalDate && value.agmDate && value.statementNature==="Adopted" && value.boardApprovalDate>value.agmDate)
      issue("boardApprovalDate","Check the approval date against the adoption meeting.");
    if (!aoc) {
      for (const kind of ["board","member","committee"]) {
        const prefix = kind+"Meeting";
        const dates = (parsed as Record<string,unknown>)[prefix+"Dates"];
        const total = value[prefix+"Count"];
        if (Array.isArray(dates)) {
          if (total === undefined || dates.length !== Number(total))
            issue(prefix+"Count","Reconcile the meeting count with the listed dates.");
          if (dates.some(d=>d<value.financialYearStart! || d>value.financialYearEnd!))
            issue(prefix+"Dates","Meeting outside the reporting period.");
        } else if (Number(total)>0) issue(prefix+"Dates","Review the meeting dates from the register.");
      }
      if (value.filingBasis==="Original" && value.previousReturnSrn) issue("previousReturnSrn","Check the original filing selection.");
      if (value.hasShareCapital==="No" && [value.paidUpCapital,value.authorisedCapital].some(n=>n && Number(n)>0))
        issue("hasShareCapital","Resolve the conflicting share capital amounts.");
      if (formType === "MGT-7" ? value.companyClass !== "Other" : value.companyClass === "Other")
        issue("companyClass","Select the annual return for the company’s year-end classification.");
      if (value.filingBasis === "Revised" && !value.previousReturnSrn)
        issue("previousReturnSrn","Enter the earlier return’s SRN.");
      if (value.hasShareCapital === "Yes") for (const key of ["authorisedCapital","paidUpCapital"]) {
        if (!value[key]) issue(key,"Enter share capital at the reporting date.");
      }
      if (value.authorisedCapital && value.paidUpCapital) {
        const cents = (amount:string) => BigInt(amount.split(".")[0])*100n + BigInt((amount.split(".")[1] ?? "").padEnd(2,"0"));
        if (cents(value.paidUpCapital) > cents(value.authorisedCapital)) issue("paidUpCapital","Paid-up capital exceeds authorised capital.");
      }
    }
  });
  const definition: FormMappingDefinition = {
    formType, formVersion:"v3-2025.07", status:"manual_assisted",
    title:aoc ? "Financial statements" : formType === "MGT-7" ? "Annual return" : "Abridged annual return",
    urlPattern:"*://*.mca.gov.in/*", defaultConfidenceThreshold:.85, fields,
    financialYearRequired:true,
    sources:[formType === "MGT-7A" ? annualFaq+"mgt-7-and-mgt-7a.html" : instructionRoot+"Instruction%20Kit_"+formType+".pdf",
      annualFaq+"commonly-asked-questions.html"],
    manualSteps:[...(aoc ? ["Check ADT-1 SRN and MCA-generated auditor rows against the signed report."] :
      ["Enter meeting dates as comma-separated YYYY-MM-DD values for review. Complete attendance and other details in the MCA Excel templates."]),
      "Download the official MCA offline template if using offline filing.",
      "Complete the remaining sections and upload attachments on MCA. Check any portal-prefilled figures against the reporting period.",
      "Complete declarations, signing and submission on MCA."],
    linkedForms:aoc ? [
      {formType:"AOC-4 CFS", when:{field:"consolidatedRequired",equals:"Yes"}},
      {formType:"AOC-1", when:{field:"subsidiaryAssociateOrJointVenture",equals:"Yes"}},
      {formType:"AOC-2", when:{field:"relatedPartyTransactions",equals:"Yes"}},
      {formType:"CSR-2", note:"Check if CSR applies under section 135 or there is unspent CSR, the statements are adopted or revised, and the filing is for FY 2024-25 or later."},
      {formType:"Auditor Report (Standalone)"},
      {formType:"Auditor Report (Consolidated)",when:{field:"consolidatedRequired",equals:"Yes"}},
      {formType:"Board Report Extract"},
    ] : [],
    requiredDocuments:aoc ? [document("financial_statement","Authenticated financial statements with Board and auditor reports","mandatory"),
      conditional("cag_test_report","CAG supplementary or test audit report","cagTestAudit"),
      conditional("cag_comments","Details of CAG comments","cagComments"),
      conditional("secretarial_audit","Secretarial audit report","secretarialAuditApplicable"),
      conditional("non_adoption","Statement explaining non-adoption at the AGM","adoptedAtAdjournedAgm"),
      conditional("agm_not_held","Statement explaining why the AGM was not held","agmHeld","No")] :
      [document("office_photo","Recent exterior photo showing the registered office name and address","mandatory"),
       document("meeting_register","Meeting registers and attendance records","conditional","Use the MCA meeting templates for reported meetings."),
       document("shareholding_pattern", "Shareholder and debenture holder list in Excel", "conditional","Attach when applicable."),
       document("agm_notice", "AGM records and extension approval", "conditional","Check AGM applicability and any grant of extension.")],
    jsonSchema: {
      $schema:"https://json-schema.org/draft/2020-12/schema", type:"object", required,
      properties:Object.fromEntries(fields.map(field=>[field.fieldKey,{type:"string",title:field.fieldLabel}])),
    },
  };
  return { definition, zodSchema:schema, fieldSchema:z.object(shape).partial() };
}
