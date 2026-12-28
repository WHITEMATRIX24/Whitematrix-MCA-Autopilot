import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { JSDOM } from "jsdom";
import { getFormMapping } from "@mca-autopilot/schemas";
import { fillFormFields } from "../src/content/autofill.js";

describe("Extension Content Script — Integration & Safety", () => {
  it("fills visible fields on local mock HTML form and leaves manual/sensitive fields untouched", () => {
    const html = readFileSync(
      resolve(__dirname, "../test-form/dir12-mock.html"),
      "utf8",
    );
    const dom = new JSDOM(html);
    const doc = dom.window.document;

    vi.stubGlobal("HTMLInputElement", dom.window.HTMLInputElement);
    vi.stubGlobal("HTMLSelectElement", dom.window.HTMLSelectElement);
    vi.stubGlobal("HTMLTextAreaElement", dom.window.HTMLTextAreaElement);
    vi.stubGlobal("HTMLButtonElement", dom.window.HTMLButtonElement);
    vi.stubGlobal("Event", dom.window.Event);

    doc.querySelectorAll("input,select").forEach(node=>Object.defineProperty(node,"getClientRects",{value:()=>[{}]}));
    const cinInput = doc.querySelector("#cin") as HTMLInputElement;
    const onInput = vi.fn();
    const onChange = vi.fn();
    cinInput.addEventListener("input", onInput);
    cinInput.addEventListener("change", onChange);

    const mapping = getFormMapping("DIR-12", "2026.1");
    const report = fillFormFields(doc, mapping.fields, {
      cin: "U72900MH2020PTC000001",
      companyName: "Placeholder Tech Solutions Private Limited",
      eventType: "Appointment",
      din: "00000001",
      directorName: "Sample Director Name",
      designation: "Additional Director",
      effectiveDate: "2026-12-01",
      directorEmail: "director@placeholder.example",
    });

    expect(report.filled).toHaveLength(8);
    expect(report.skipped).toEqual(["boardResolutionAttachment"]);
    expect(report.unmatched).toEqual([]);
    expect(report.ambiguous).toEqual([]);
    expect(report.pausedForReview).toBe(false);

    expect(cinInput.value).toBe("U72900MH2020PTC000001");
    expect((doc.querySelector("#captchaInput") as HTMLInputElement).value).toBe("");
    expect((doc.querySelector("#otpInput") as HTMLInputElement).value).toBe("");
    expect((doc.querySelector("#dscPassword") as HTMLInputElement).value).toBe("");
    expect(onInput).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("pauses and skips ambiguous selectors or captcha-named inputs", () => {
    const dom = new JSDOM(`
      <form>
        <input id="cin" name="cin" type="text" />
        <input id="cin_dup" name="cin" type="text" />
        <input id="companyName" name="companyName" placeholder="captcha" type="text" />
      </form>
    `);
    const doc = dom.window.document;

    vi.stubGlobal("HTMLInputElement", dom.window.HTMLInputElement);
    vi.stubGlobal("HTMLSelectElement", dom.window.HTMLSelectElement);
    vi.stubGlobal("HTMLTextAreaElement", dom.window.HTMLTextAreaElement);
    vi.stubGlobal("HTMLButtonElement", dom.window.HTMLButtonElement);
    vi.stubGlobal("Event", dom.window.Event);

    const mapping = getFormMapping("DIR-12", "2026.1");
    const report = fillFormFields(doc, mapping.fields, {
      cin: "U72900MH2020PTC000001",
      companyName: "Placeholder Tech Solutions Private Limited",
    });

    expect(report.ambiguous).toContain("cin");
    expect(report.skipped).toContain("companyName");
    expect(report.pausedForReview).toBe(true);
    expect((doc.querySelector("#companyName") as HTMLInputElement).value).toBe("");
  });
});

it("fills one exact reviewed field, skipping duplicates, existing content and sensitive labels", async()=>{
  const {fillReviewedValue} = await import("../src/content/autofill.js");
  const dom = new JSDOM('<label>Turnover<input name="turnover"></label><label>OTP<input id="cin"></label><input name="din"><input name="din">');
  for (const key of ["HTMLInputElement","HTMLSelectElement","HTMLTextAreaElement","HTMLButtonElement","Event"] as const)
    vi.stubGlobal(key,dom.window[key]);
  const doc=dom.window.document;
  doc.querySelectorAll("input").forEach(input=>Object.defineProperty(input,"getClientRects",{value:()=>[{}]}));
  expect(fillReviewedValue(doc,"turnover","Turnover","1234")).toBe(true);
  expect(fillReviewedValue(doc,"turnover","Turnover","9999")).toBe(false);
  expect(fillReviewedValue(doc,"cin","CIN","1234")).toBe(false);
  expect(fillReviewedValue(doc,"din","DIN","1234")).toBe(false);
  expect(doc.querySelector("input")?.value).toBe("1234");
});

it("preserves filled, disabled, hidden and readonly controls during bulk autofill",()=>{
  const dom = new JSDOM('<form><input id="cin" value="existing"><input id="companyName" disabled><div hidden><input id="din"></div><input id="directorName" readonly><input id="directorEmail"></form>');
  for (const key of ["HTMLInputElement","HTMLSelectElement","HTMLTextAreaElement","HTMLButtonElement","Event"] as const)
    vi.stubGlobal(key,dom.window[key]);
  const doc=dom.window.document;
  doc.querySelectorAll("input").forEach(input=>Object.defineProperty(input,"getClientRects",{value:()=>[{}]}));
  const values={cin:"U72900MH2020PTC000001",companyName:"Example",din:"00000001",directorName:"Person",directorEmail:"person@example.com"};
  expect(fillFormFields(doc,getFormMapping("DIR-12").fields,values).filled).toEqual(["directorEmail"]);
  expect((doc.querySelector("#cin") as HTMLInputElement).value).toBe("existing");
});

it.each(["AOC-4","MGT-7","MGT-7A"])("keeps %s portal writes disabled even with approved values",form=>{
  const mapping=getFormMapping(form);
  const dom=new JSDOM("<form>"+mapping.fields.map(f=>'<input id="'+f.fieldKey+'">').join("")+"</form>",
    {url:"https://www.mca.gov.in/"});
  const values=Object.fromEntries(mapping.fields.map(f=>[f.fieldKey,"sample"]));
  expect(mapping.status).toBe("manual_assisted");
  expect(mapping.fields.every(f=>f.selectors.length===0)).toBe(true);
  const report=fillFormFields(dom.window.document,mapping.fields,values);
  expect(report.filled).toEqual([]);
  expect([...dom.window.document.querySelectorAll("input")].every(el=>el.value==="")).toBe(true);
});

it("matches renamed local fields by exact semantic labels and refuses ambiguous matches",()=>{
  const dom = new JSDOM('<form><label for="random1">Name of the company</label><input id="random1"><label>Director Identification Number<input id="random2"></label><label>Director Identification Number<input id="random3"></label><label>Director email address<input id="random4" type="email"></label></form>',{url:"http://localhost/dir12-mock.html"});
  for (const key of ["HTMLInputElement","HTMLSelectElement","HTMLTextAreaElement","HTMLButtonElement","Event"] as const)
    vi.stubGlobal(key,dom.window[key]);
  const doc=dom.window.document;
  doc.querySelectorAll("input").forEach(input=>Object.defineProperty(input,"getClientRects",{value:()=>[{}]}));
  const report=fillFormFields(doc,getFormMapping("DIR-12").fields,{companyName:"Synthetic Company",din:"00000001",directorEmail:"test@example.com"},doc,true);
  expect(report.filled).toEqual(["companyName","directorEmail"]);
  expect(report.ambiguous).toContain("din");
  expect((doc.querySelector("#random2") as HTMLInputElement).value).toBe("");
});
