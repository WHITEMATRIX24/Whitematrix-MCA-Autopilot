const mca = "https://www.mca.gov.in";
const set1 = mca+"/content/dam/mca/pdf/WebinarPresentationofMCA21V3LoginRegistrationandCompanyGoLive.pdf#page=23";
const set2 = mca+"/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf";
const set3 = mca+"/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open";
const companyDirectory = mca+"/content/mca/global/en/mca/e-filing/company-forms-download.html";
const incorporation = mca+"/content/mca/global/en/help-faq/faqs/company-services/incorporation.html";
const llpDirectory = mca+"/content/mca/global/en/mca/llp-e-filling.html";
const instructions: Record<string,string> = {
  FiLLiP: "Check conversion type. Link Form 17 for a firm or Form 18 for a private or unlisted public company conversion.",
  "LLP Form 17": "Prepare with FiLLiP for conversion of a firm into an LLP.",
  "LLP Form 18": "Prepare with FiLLiP for conversion of a private or unlisted public company into an LLP.",
  "LLP Form 23": "Review the application for a direction to change an LLP name.",
  "LLP Form 31": "Review the application for compounding an offence.",
  "LLP Form 32": "Check the defect notice and prepare a rectification addendum.",
  "LLP BEN 2": "Review declarations under section 90.",
  "LLP Form 4D": "Review declarations of beneficial interest in contributions.",
};
const groups = [
  [set1, "company", "CHG-1|CHG-4|CHG-6|CHG-8|CHG-9|DIR-3 KYC|DIR-3 KYC Web|DPT-3|DPT-4"],
  [set2, "company", "DIR-12|DIR-11|DIR-3|DIR-3C|DIR-5|DIR-6|INC-12|INC-18|INC-20|INC-20A|INC-22|INC-23|INC-24|INC-27|INC-28|INC-4|INC-6|MGT-14|MR-1|MR-2|NDH-4|PAS-3|SH-7|SH-11|SH-8|SH-9|NDH-1|NDH-2|NDH-3|GNL-3|PAS-6|MGT-3|PAS-2|DIR-9|DIR-10|AOC-5|FC-1|FC-2|FC-3|FC-4|GNL-2|GNL-4|MSC-1|MSC-3|MSC-4|RD-1"],
  [set3, "company", "AOC-4|Auditor Report (Consolidated)|Auditor Report (Standalone)|Board Report Extract|AOC-1|AOC-2|AOC-4 NBFC (Ind AS)|AOC-4 CFS NBFC (Ind AS)|AOC-4 CFS|CSR-2|AOC-4 XBRL|MGT-7|MGT-7A|MGT-15|ADT-1|ADT-2|ADT-3|ADT-4|GNL-1|INC-22A|CSR-1|CRA-2|CRA-4|CRL-1|LEAP-1|Complaint form|23C|23D|23B|I-XBRL|A-XBRL|20B|21A|23AC|23ACA|23AC-XBRL|23ACA-XBRL|66"],
  [incorporation, "company", "SPICe+ Part A|SPICe+ Part B|AGILE-PRO-S|INC-33|INC-34|INC-9|INC-13|INC-31|URC-1|RUN"],
  [companyDirectory, "company", "BEN-2|MGT-6|IEPF-1|IEPF-1A|IEPF-2|IEPF-4|MSME-1|STK-2|IEPF-5|IEPF-5 EVR|ADJ"],
  [llpDirectory, "llp", "RUN-LLP|FiLLiP|LLP Form 3|LLP Form 4|LLP Form 5|LLP Form 8|LLP Form 11|LLP Form 12|LLP Form 15|LLP Form 22|LLP Form 23|LLP Form 24|LLP Form 25|LLP Form 27|LLP Form 28|LLP Form 31|LLP Form 32|LLP BEN 2|LLP Form 4D|LLP-ADJ"],
  [mca+"/content/dam/mca-aem-forms/instructionkits/Instruction%20Kit_Form%20FiLLiP.pdf#page=4", "llp", "LLP Form 17|LLP Form 18"],
] as const;

export const catalogVersion = "mca-v3-2026.12.1";
export const formCatalog = groups.flatMap(([source, entity, forms]) =>
  forms.split("|").map(formType => ({
    formType, source, entity, guidance:instructions[formType], version:catalogVersion,
    workflow: /XBRL/.test(formType) ? "xbrl" : "manual",
  })),
);
