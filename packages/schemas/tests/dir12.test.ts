import { describe, expect, it } from "vitest";
import {
  getFormMapping,
  isConfidenceUncertain,
  listFormProfiles,
  listSupportedForms,
  normalizeFormPayload,
  validateFormPayload,
} from "../src/index.js";

describe("@mca-autopilot/schemas — Multi-Form Registry & DIR-12 Pilot", () => {
  const validSyntheticPayload = {
    cin: "u72900mh2020ptc000001 ",
    companyName: "  Placeholder   Tech Solutions Private Limited ",
    eventType: "Appointment",
    din: "0000-0001",
    directorName: "Sample  Director Name",
    designation: "Additional Director",
    effectiveDate: "2026-12-01",
    directorEmail: "  DIRECTOR@Placeholder.Example ",
  };

  it("registers DIR-12 as pilot and AOC-4, MGT-7, MGT-7A as manual-assistance profiles", () => {
    expect(listSupportedForms()).toEqual(["DIR-12", "AOC-4", "MGT-7", "MGT-7A"]);

    const profiles = listFormProfiles();
    expect(profiles.find((p) => p.formType === "DIR-12")?.status).toBe("pilot");
    expect(profiles.find((p) => p.formType === "AOC-4")?.status).toBe("manual_assisted");
    expect(profiles.find((p) => p.formType === "MGT-7")?.status).toBe("manual_assisted");
    expect(profiles.find((p) => p.formType === "MGT-7A")?.status).toBe("manual_assisted");
  });

  it("exposes advisory document requirements and manualOnly attachments on DIR-12", () => {
    const mapping = getFormMapping("DIR-12", "2026.1");
    expect(mapping.requiredDocuments.length).toBeGreaterThan(0);
    expect(mapping.requiredDocuments.every((d) => d.isAdvisory)).toBe(true);
    expect(
      mapping.fields.some((f) => f.fieldKey === "boardResolutionAttachment" && f.manualOnly),
    ).toBe(true);
  });

  it("normalizes and validates a complete synthetic DIR-12 payload", () => {
    const mapping = getFormMapping("DIR-12", "2026.1");
    const normalized = normalizeFormPayload(mapping, validSyntheticPayload);
    expect(normalized.cin).toBe("U72900MH2020PTC000001");
    expect(normalized.din).toBe("00000001");
    expect(normalized.directorEmail).toBe("director@placeholder.example");

    const result = validateFormPayload("DIR-12", validSyntheticPayload, "2026.1");
    expect(result.isValid).toBe(true);
    expect(result.formVersion).toBe("2026.1");
    expect(result.completenessScore).toBe(100);
    expect(result.issues).toEqual([]);
  });

  it("evaluates per-field confidence thresholds deterministically", () => {
    const mapping = getFormMapping("DIR-12", "2026.1");
    // CIN requires 0.95
    expect(isConfidenceUncertain(mapping, "cin", 0.91)).toBe(true);
    expect(isConfidenceUncertain(mapping, "cin", 0.96)).toBe(false);
    // directorName uses 0.85
    expect(isConfidenceUncertain(mapping, "directorName", 0.86)).toBe(false);
    expect(isConfidenceUncertain(mapping, "directorName", null)).toBe(true);
  });

  it("flags missing fields, invalid formats, and unverified placeholder forms", () => {
    const dir12Result = validateFormPayload("DIR-12", {
      cin: "INVALID_CIN",
      din: "123",
      companyName: "Placeholder Tech Solutions Private Limited",
    });

    expect(dir12Result.isValid).toBe(false);
    expect(dir12Result.issues.find((i) => i.fieldKey === "cin")?.status).toBe("invalid");
    expect(dir12Result.issues.find((i) => i.fieldKey === "directorEmail")?.status).toBe("missing");

    const aoc4Result = validateFormPayload("AOC-4", {}, "placeholder-0.1");
    expect(aoc4Result.isValid).toBe(false);
    expect(aoc4Result.issues[0]?.fieldKey).toBe("_form");
  });
});

const period = {
  cin:"U72900MH2020PTC000001", companyName:"Example Private Limited",
  financialYear:"2025-26", financialYearStart:"2025-04-01", financialYearEnd:"2026-03-31",
};
it("validates the AOC-4 supported fields and publishes manual and linked requirements", ()=>{
  const data = {...period, consolidatedRequired:"Yes", subsidiaryAssociateOrJointVenture:"Yes",
    relatedPartyTransactions:"No", csrApplicability:"None", statementNature:"Adopted"};
  expect(validateFormPayload("AOC-4",data).isValid).toBe(true);
  expect(validateFormPayload("AOC-4",{...data,agmHeld:"Yes"}).issues.some(issue=>issue.fieldKey==="agmDate")).toBe(true);
  expect(validateFormPayload("AOC-4",{...data,financialYearEnd:"2026-02-30"}).isValid).toBe(false);
  expect(getFormMapping("AOC-4").linkedForms?.some(link=>link.formType==="AOC-4 CFS")).toBe(true);
});
it.each([["MGT-7","Other"],["MGT-7A","Small company"]])("validates %s eligibility, capital and revised returns",(form,companyClass)=>{
  const data={...period,companyClass,filingBasis:"Original",hasShareCapital:"Yes",authorisedCapital:"25000",paidUpCapital:"20000.25"};
  expect(validateFormPayload(form,data).isValid).toBe(true);
  expect(validateFormPayload(form,{...data,companyClass:companyClass==="Other"?"OPC":"Other"}).isValid).toBe(false);
  expect(validateFormPayload(form,{...data,paidUpCapital:"25000.01",filingBasis:"Revised"}).issues.map(issue=>issue.fieldKey))
    .toEqual(expect.arrayContaining(["paidUpCapital","previousReturnSrn"]));
  expect(validateFormPayload(form,{turnover:"1234"},undefined,true).isValid).toBe(true);
});

it.each(["MGT-7","MGT-7A"])("checks %s meeting evidence and inconsistent answers",form=>{
  const payload = {...period,companyClass:form==="MGT-7"?"Other":"Small company",filingBasis:"Original",
    hasShareCapital:"No",boardMeetingCount:"2",boardMeetingDates:"2025-05-01, 2026-03-31"};
  expect(validateFormPayload(form,payload).isValid).toBe(true);
  for (const change of [{boardMeetingCount:"1"},{boardMeetingDates:"2024-05-01,2025-10-01"},
    {boardMeetingDates:"2025-02-30,2025-10-01"},{paidUpCapital:"1"},{agmHeld:"No",agmDate:"2026-05-01"},
    {agmExtensionGranted:"No",agmExtensionSrn:"T12345678"},{financialYearEnd:"2126-03-31"}])
    expect(validateFormPayload(form,{...payload,...change}).isValid).toBe(false);
  expect(getFormMapping(form).fields.some(f=>f.fieldKey==="committeeMeetingDates")).toBe(form==="MGT-7");
});

import { attachmentStatus, formCatalog } from "../src/index.js";
it("applies the AOC-4 checklist only from explicit reviewed answers",()=>{
  const rules=getFormMapping("AOC-4").requiredDocuments.filter(d=>d.when);
  expect(rules).toHaveLength(5);
  for (const doc of rules) {
    const {field,equals}=doc.when!;
    expect(attachmentStatus(doc,{})).toBe("Check applicability");
    expect(attachmentStatus(doc,{[field]:equals})).toBe("Required by reviewed answer");
    expect(attachmentStatus(doc,{[field]:equals==="Yes"?"No":"Yes"})).toBe("Condition not met");
  }
});
it("publishes separate sourced directory entries and mandatory annual return photos",()=>{
  expect(new Set(formCatalog.map(f=>f.formType)).size).toBe(formCatalog.length);
  expect(formCatalog.filter(f=>f.entity==="llp")).toHaveLength(22);
  for(const entry of formCatalog) expect(new URL(entry.source).hostname).toBe("www.mca.gov.in");
  for(const form of ["MGT-7","MGT-7A"]) expect(getFormMapping(form).requiredDocuments)
    .toContainEqual(expect.objectContaining({docType:"office_photo",requirementLevel:"mandatory"}));
});
