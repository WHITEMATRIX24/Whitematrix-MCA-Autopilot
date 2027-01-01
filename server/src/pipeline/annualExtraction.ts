import { annualLabels, isFinancialYear, type FormMappingDefinition } from "@mca-autopilot/schemas";
import { INVENTORY_ID_TO_KEY } from "../services/aocCoverage.js";
import type { DocumentExtractionOutput } from "./documentExtractor.js";

const choices: Record<string,string[]> = {
  csrApplicability:["Section 135","Unspent CSR amount","None"],
  statementNature:["Adopted","Provisional unadopted","Revised"],
  companyClass:["OPC","Small company","Other"],
  filingBasis:["Original","Revised"],
};
for (const key of ["secretarialAuditApplicable","cagTestAudit","cagComments","adoptedAtAdjournedAgm",
  "agmHeld","agmExtensionGranted","hasShareCapital","consolidatedRequired",
  "subsidiaryAssociateOrJointVenture","relatedPartyTransactions"]) choices[key]=["Yes","No"];

const aliases: Record<string,string> = {
  "whether adopted in adjourned agm":"adoptedAtAdjournedAgm",
  "whether the secretarial audit is applicable":"secretarialAuditApplicable",
  "whether cag of india has conducted supplementary or test audit under section 143":"cagTestAudit",
  "whether agm held":"agmHeld", "whether annual general meeting (agm) held":"agmHeld",
  "whether any extension for agm granted":"agmExtensionGranted",
  "srn of gnl-1":"agmExtensionSrn", "srn of adt-1":"adt1Srn",
  "company class":"companyClass","has share capital":"hasShareCapital",
  "filing basis":"filingBasis","board approval date for financial statements":"boardApprovalDate",
  "date of board of directors' meeting in which financial statements are approved":"boardApprovalDate",
};
const keys = new Map([...Object.entries(annualLabels).map(([key,label])=>[label.toLowerCase(),key] as const),
  ...Object.entries(aliases)]);

function iso(raw:string) {
  const parts = raw.trim().split(/[./-]/);
  if (parts.length !== 3) return raw.trim();
  const [y,m,d] = parts[0].length===4 ? parts : parts.reverse();
  return [y,m.padStart(2,"0"),d.padStart(2,"0")].join("-");
}

// Only explicit answers on the same line qualify. Never infer No from missing evidence.
export function annualAnswer(label:string,raw:string) {
  const key = keys.get(label.trim().toLowerCase());
  if (!key) return;
  let value = raw.trim();
  if (choices[key]) {
    const answer = choices[key].find(v=>v.toLowerCase()===value.toLowerCase());
    if (!answer) return;
    value = answer;
  } else if (key.endsWith("Srn")) {
    if (!/^[a-z0-9]{8,20}$/i.test(value)) return;
    value=value.toUpperCase();
  } else if (key.endsWith("Count")) {
    if (!/^\d{1,6}$/.test(value)) return;
  } else if (key.endsWith("Dates")) {
    value=value.split(/[,;]/).map(iso).join(", ");
  } else if (key==="boardApprovalDate") value=iso(value);
  else if (!['employeeBenefits', 'depreciationExpense', 'auditorPayments', 'materialsConsumed', 'stockPurchases', 'inventoryChange', 'managerialRemuneration', 'insuranceExpense', 'powerFuel',"agmNotHeldReason","membershipNumber","totalAssets","totalLiabilities","totalEquity","totalIncome","totalExpenses","taxExpense","auditFees","financeCosts","otherExpenses","auditorOpinion","employeeDisclosure","directorDin","serviceCode"].includes(key)) return;
  return {key,value};
}

export function forFiling(output:DocumentExtractionOutput, mapping:FormMappingDefinition, year?:string, cin?:string) {
  if (!mapping.financialYearRequired) return output;
  const fields = new Map(mapping.fields.map(f=>[f.fieldKey,f]));
  const candidates = output.candidates.filter(c=>fields.has(c.fieldKey)).map(c=>{
    const field = fields.get(c.fieldKey)!;
    let value = c.extractedValue;
    if (cin && c.fieldKey==="cin" && value!==cin.toUpperCase())
      throw new Error("CIN differs from the filing company. Check for multiple companies in the document.");
    if (c.fieldKey==="financialYear") {
      const [start,end] = value.split(/\s*[-/]\s*/);
      if (end?.length===4 && Number(start)+1!==Number(end)) throw new Error("Check the document financial year.");
      value=start+"-"+end.slice(-2);
      if (!isFinancialYear(value) || (year && year!==value))
        throw new Error("Document financial year conflicts with selected filing. Separate reporting periods before upload.");
    }
    if (year && c.fieldKey==="financialYearEnd" && Number(value.slice(0,4))!==Number(year.slice(0,4))+1)
      throw new Error("Document year end conflicts with selected filing.");
    if (["turnover","netWorth","authorisedCapital","paidUpCapital","profitAfterTax"].includes(c.fieldKey)) {
      const amount=value.replace(/^(?:INR|Rs\.?|₹)\s*/i,"");
      if (/^-?(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,2})?$/.test(amount))
        value=amount.replace(/,/g,"");
    }
    return {...c,extractedValue:value,section:field.section,fieldLabel:field.fieldLabel};
  });
  return {...output,candidates};
}

/** AOC-4 values the text rules found that the short review form has no field for, such as authorised capital. */
export function otherFormValues(output:DocumentExtractionOutput, mapping:FormMappingDefinition, year:string) {
  const mapped = new Set(mapping.fields.map(f=>f.fieldKey));
  return output.candidates.flatMap(c=>{
    const id = Object.keys(INVENTORY_ID_TO_KEY).find(k=>INVENTORY_ID_TO_KEY[Number(k)]===c.fieldKey);
    // Values with evidence came from the Python reader, which already lists them.
    if (!id || c.evidence || mapped.has(c.fieldKey)) return [];
    const amount = c.extractedValue.replace(/^(?:INR|Rs\.?|₹)\s*/i,"");
    return [{ field:c.fieldKey, label:c.fieldLabel, raw:c.extractedValue, page:c.sourcePage, location:"Page "+c.sourcePage,
      value:/^[\d,]+(?:\.\d+)?$/.test(amount) ? amount.replace(/,/g,"") : c.extractedValue, inventoryId:Number(id), period:year }];
  });
}
