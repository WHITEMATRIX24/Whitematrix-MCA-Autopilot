import { annualAnswer } from "./annualExtraction.js";
import { labels } from "@mca-autopilot/schemas";
import type { ExtractedPageText } from "./ocrService.js";

export interface ExtractedCandidate {
  fieldKey: string;
  fieldLabel: string;
  section: string;
  extractedValue: string;
  confidenceScore: number;
  sourcePage: number;
  evidenceSnippet: string;
  evidence?: Record<string,string|number|null>;
}

export interface DocumentExtractionOutput {
  docType: string;
  classificationConfidence: number;
  candidates: ExtractedCandidate[];
}

export function classifyDocumentText(pages: ExtractedPageText[]): {
  docType: string;
  confidence: number;
} {
  const fullText = pages.map((p) => p.text).join(" ").toLowerCase();
  const title = fullText.slice(0,1200);
  const types: [RegExp,string][] = [
    [/\b(?:form\s*)?(?:dir[- ]?12|aoc[- ]?4|mgt[- ]?7a?|inc[- ]?22|pas[- ]?3|adt[- ]?1|mgt[- ]?14)\b/,"previous_roc_filing"],
    [/memorandum of association|\bmoa\b/,"moa"], [/articles of association|\baoa\b/,"aoa"],
    [/meeting register|(?:board|member|committee) meeting dates:/,"meeting_register"], [/annual report/,"annual_report"], [/register of directors|director particulars|director records/,"director_record"],
    [/financial statements/,"financial_statement"], [/balance sheet/,"balance_sheet"],
    [/profit (?:and|&) loss|statement of profit or loss/,"profit_and_loss"],
  ];
  for (const [pattern,docType] of types) if (pattern.test(title)) return {docType,confidence:0.86};
  if (/certificate of incorporation/.test(fullText)) return {docType:"incorporation_certificate", confidence:0.92};
  if (/annual return|mgt-7/.test(fullText)) return {docType:"annual_return", confidence:0.9};
  if (/independent auditor.s report/.test(fullText)) return {docType:"auditor_report", confidence:0.9};
  if (/shareholding pattern/.test(fullText)) return {docType:"shareholding_pattern", confidence:0.9};
  if (/annual general meeting|agm notice/.test(fullText)) return {docType:"agm_notice", confidence:0.85};
  if (fullText.includes("dir-2") || fullText.includes("consent to act as director")) {
    return { docType: "dir2_consent", confidence: 0.92 };
  }
  if (
    fullText.includes("board resolution") ||
    fullText.includes("certified true copy") ||
    fullText.includes("resolved that")
  ) {
    return { docType: "board_resolution", confidence: 0.9 };
  }
  if (fullText.includes("balance sheet") || fullText.includes("auditor")) {
    return { docType: "financial_statement", confidence: 0.85 };
  }
  if (/\bdin\b/.test(fullText)) return {docType:"director_record",confidence:0.65};
  if (/\bturnover\b|paid.up capital/.test(fullText)) return {docType:"financial_statement",confidence:0.6};
  return { docType: "unclassified", confidence: 0.4 };
}

function buildSnippet(text: string, matchIndex: number, matchLen: number): string {
  const start = Math.max(0, matchIndex - 25);
  const end = Math.min(text.length, matchIndex + matchLen + 35);
  return text.slice(start, end).trim();
}

const date = /(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})\b/;
const amount = /(?:(?:Rs\.?|INR|₹)\s*)?[-(]?[\d,]+(?:\.\d+)?\)?(?:[ \t]*(?:lakhs?|crores?|millions?))?/;
const line = /[^\s:][^\r\n]{0,239}/;
const mail = /[\w.%+-]+@[\w.-]+\.[a-z]{2,}/;
const rules: [string, RegExp, RegExp][] = [
  ["companyName", /company(?: name)?|name of (?:the )?(?:company|llp)|to/, /[\w &.,()'-]+?(?:limited|ltd\.?|llp)\b/],
  ["din", /din|director identification number(?:[ \t]*\(din\))?/, /\d{8}\b/],
  ["directorName", /name of (?:the )?(?:appointee|director)|director name/, /[a-z .'-]{3,80}?(?=\s+(?:din|designation|email|effective|date)\b|[ \t]*$)/],
  ["directorEmail", /director(?:'s)? e-?mail(?: id)?/, mail],
  ["companyEmail", /company e-?mail(?: id)?|e-?mail(?: id)? of (?:the )?company/, mail],
  ["llpin", /llpin/, /[a-z]{3}-\d{4}\b/],
  ["companyPan", /company pan|pan of (?:the )?company|pan/, /[a-z]{3}C[a-z]\d{4}[a-z]\b/],
  ["gstin", /gstin/, /\d{2}[a-z]{5}\d{4}[a-z][a-z0-9]Z[a-z0-9]\b/],
  ["registeredOffice", /registered office(?: address)?|address of (?:the )?registered office/, /(?!(?:of|is|at|was|situated)\b)[^\s:][^\r\n]{0,239}/],
  ["incorporationDate", /date of incorporation|incorporation date/, date],
  ["effectiveDate", /effective date(?: of appointment)?|date of (?:appointment|cessation|resignation)/, date],
  ["agmDate", /date of (?:the )?(?:agm|annual general meeting)|agm date/, date],
  ["boardMeetingDate", /date of (?:the )?board meeting|board meeting date/, date],
  ["resolutionDate", /date of (?:board )?resolution|resolution date/, date],
  ["allotmentDate", /date of allotment|allotment date/, date],
  ["auditorName", /name of (?:the )?auditor|auditor(?:'s)? name|audit firm name/, line],
  ["auditorFrn", /frn|firm registration (?:number|no\.?)/, /[a-z0-9/-]{4,24}/],
  ["membershipNumber", /membership (?:number|no\.?)/, /\d{5,8}\b/],
  ["financialYearStart", /financial year (?:start|from)(?: date)?/, date],
  ["financialYearEnd", /financial year (?:end|to)(?: date)?/, date],
  ["agmDueDate", /(?<!extended )(?:due date of (?:the )?agm|agm due date)/, date],
  ["extendedAgmDueDate", /extended (?:due date of agm|agm due date)/, date],
  ["financialYear", /financial year|fy/, /\d{4}\s*[-/]\s*\d{2,4}\b/],
  ["srn", /srn|service request number/, /[a-z0-9]{8,20}\b/],
  ["roc", /roc(?: name)?|registrar of companies/, line],
  ["memberCount", /(?:number|no\.?) of members/, /\d{1,7}\b/],
  ["authorisedCapital", /authori[sz]ed (?:share )?capital/, amount],
  ["paidUpCapital", /paid[- ]up (?:share )?capital/, amount],
  ["turnover", /(?:total )?turnover/, amount], ["netWorth", /net worth/, amount],
  ["profitAfterTax", /profit after tax|pat/, amount],
  ["numberOfShares", /number of shares(?: allotted)?/, amount], ["faceValue", /face value/, amount],
];

export function extractDocumentCandidates(pages: ExtractedPageText[]): DocumentExtractionOutput {
  const classification = classifyDocumentText(pages);
  const candidates: ExtractedCandidate[] = [];
  for (const {pageNumber, text, method} of pages) {
    const seen = new Set<string>();
    function collect(key:string, regex:RegExp, fixed?: string) {
      for (const m of text.matchAll(regex)) add(key,m,fixed);
    }
    function add(key:string,m:RegExpMatchArray,fixed?:string) {
        let value = fixed ?? m[1].trim();
        if (key === "designation") {
          const canonical = ["Director","Additional Director","Managing Director","Whole-time Director","Nominee Director"];
          value = canonical.find(v=>v.toLowerCase() === value.toLowerCase()) ?? value;
        }
        if (key==="companyName") value=value.replace(/\s+/g," ");
        if (key.endsWith("Date") || ["financialYearStart","financialYearEnd"].includes(key)) {
          const parts = value.split(/[-/.]/);
          const [y,mo,d] = parts[0].length === 4 ? parts : parts.reverse();
          value = [y,mo.padStart(2,"0"),d.padStart(2,"0")].join("-");
          const parsed = new Date(value);
          if (isNaN(+parsed) || parsed.toISOString().slice(0,10) !== value) return;
        }
        if (["cin","companyPan","gstin","llpin","srn"].includes(key)) value = value.toUpperCase();
        if (/^(?:n\/?a|not available|nil|null|unknown|[-–]+)$/i.test(value)) return;
        if (!value || seen.has(key+":"+value)) return;
        seen.add(key+":"+value);
        candidates.push({fieldKey:key,fieldLabel:labels[key] ?? key,section:"MCA / ROC",extractedValue:value,
          confidenceScore:method === "tesseract_ocr" ? 0.65 : 0.8,sourcePage:pageNumber,evidenceSnippet:buildSnippet(text,m.index!,m[0].length)});
    }
    for (const match of text.matchAll(/^([^:\r\n]{1,120}):[ \t]*([^\r\n]{1,4000})$/gm)) {
      const answer = annualAnswer(match[1],match[2]);
      if (answer) add(answer.key,match,answer.value);
    }
    if (["incorporation_certificate","moa","aoa"].includes(classification.docType))
      collect("companyName", /^(?:[ \t]*)([A-Z0-9][\w &.,()'-]{1,150}?(?:Limited|Ltd\.?|LLP))[ \t]*$/gim);
    if (/\bForm\s+No\.?\s*AOC[- ]4\b/i.test(pages[0]?.text ?? "")) {
      collect("companyName", /\bname of the company[ \t]+([A-Z][A-Z &.,()'-]*(?:\n[A-Z &.,()'-]+)?(?:LIMITED|LLP))\b/g);
      collect("authorisedCapital", /authorised capital of the company as on the date of filing[ \t]+([\d,]+(?:\.\d+)?)/gi);
      collect("financialYearStart", /\*From\s*\(DD\/MM\/YYYY\)\s*(\d{2}\/\d{2}\/\d{4})/gi);
      collect("financialYearEnd", /\*To\s*\(DD\/MM\/YYYY\)\s*(\d{2}\/\d{2}\/\d{4})/gi);
      collect("boardApprovalDate", /date of board of directors' meeting in which financial statements are approved\s*\(DD\/MM\/YYYY\)\s*(\d{2}\/\d{2}\/\d{4})/gi);
    }
    collect("cin", /\b([UL]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6})\b/gi);
    for (const [key,label,pattern] of rules) {
      collect(key,new RegExp(String.raw`\b(?:${label.source})(?!\w)\.?[ \t]*(?:[:#–-][ \t]*|[ \t]+)(${pattern.source})`,"gim"));
    }
    const directorContext = /\bDIN\b|consent to act as director|director identification number/i.test(text);
    if (directorContext) {
      collect("eventType", /\bchange in designation\b/gi, "Change in Designation");
      collect("eventType", /\bappointment\b/gi, "Appointment");
      collect("eventType", /\b(?:cessation|resignation)\b/gi, "Cessation");
      collect("designation", /\b(?:designation\s*[:–-]?\s*|appointment of )((?:(?:Managing|Whole-time|Additional|Nominee) )?Director)\b/gi);
      if (!/company e-?mail|e-?mail(?: id)? of (?:the )?company/i.test(text))
        collect("directorEmail", /^[ \t]*([\w.%+-]+@[\w.-]+\.[a-z]{2,})[ \t]*$/gim);
    }
  }
  return {docType:classification.docType,classificationConfidence:classification.confidence,candidates};
}
