import { identifyFiling } from "../src/pipeline/aocPreview.js";
import { it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { getFormMapping } from "@mca-autopilot/schemas";
import { processDocumentContent } from "../src/pipeline/ocrService.js";
import { extractDocumentCandidates } from "../src/pipeline/documentExtractor.js";
import { enrich } from "../src/pipeline/python.js";
import { forFiling } from "../src/pipeline/annualExtraction.js";

it.skipIf(process.env.MCA_TEMP_DB !== "yes")(
  "reads a different AOC-4 company, reversed columns and graphical controls",
  async () => {
    const pdf = execFileSync("../backend/.venv/bin/python", [
      "-c",
      `
import io, sys
from reportlab.pdfgen.canvas import Canvas
buf=io.BytesIO()
c=Canvas(buf,pagesize=(600,840))
c.setFont("Helvetica",9)
def row(y,label,value):
    c.drawString(20,y,label)
    c.drawString(345,y,value)
c.drawString(20,817,"Form No. AOC-4")
row(780,"Corporate Identity Number","U72900MH2020PTC000099")
row(745,"Name of the company","Orchid Sample")
c.drawString(345,733,"Private Limited")
row(700,"From (DD/MM/YYYY)","01/04/2022")
row(675,"To (DD/MM/YYYY)","31/03/2023")
def controls(y,label,marks):
    c.drawString(20,y,label)
    for x,v in [(360,"Yes"),(445,"No")]:
        c.drawString(x,y,v)
        c.circle(x-7,y+3.5,4)
        if v in marks: c.circle(x-7,y+3.5,2,fill=1,stroke=0)
controls(630,"Annual general meeting (AGM) held",["No"])
controls(590,"Extension for AGM granted",["Yes"])
controls(550,"Whether secretarial audit is applicable",[])
controls(510,"Adopted in adjourned AGM",["Yes","No"])
c.showPage()
c.drawString(270,720,"Previous reporting")
c.drawString(420,720,"Current reporting")
c.drawString(20,690,"Equity and liabilities")
for y,label,amount in [(650,"Share capital","12,000"),(620,"Reserves and surplus","-450.32"),(590,"Money received against share","0"),(560,"Total","15800")]:
    c.drawString(20,y,label)
    c.drawString(280,y,"345")
    c.drawString(430,y,amount)
c.save()
sys.stdout.buffer.write(buf.getvalue())
`,
    ]);
    expect(await identifyFiling(pdf)).toMatchObject({
      name: "Orchid Sample Private Limited",
      cin: "U72900MH2020PTC000099",
      year: "2022-23",
    });
    const { pages } = await processDocumentContent(pdf, "pdf");
    const raw = extractDocumentCandidates(pages);
    const { supplemental } = await enrich(raw, pages, "pdf", pdf, "2022-23");
    const { candidates } = forFiling(
      raw,
      getFormMapping("AOC-4"),
      "2022-23",
      "U72900MH2020PTC000099",
    );
    const fields = Object.fromEntries(
      candidates.map((c) => [c.fieldKey, c.extractedValue]),
    );
    expect(fields).toMatchObject({
      cin: "U72900MH2020PTC000099",
      companyName: "Orchid Sample Private Limited",
      financialYear: "2022-23",
      agmHeld: "No",
      agmExtensionGranted: "Yes",
      totalEquity: "11549.68",
      totalLiabilities: "4250.32",
    });
    expect(fields.secretarialAuditApplicable).toBeUndefined();
    expect(fields.adoptedAtAdjournedAgm).toBeUndefined();
    expect(supplemental.find((r) => r.field === "reserves")).toMatchObject({
      page: 2,
      previous: "345",
      value: "-450.32",
    });
    expect(
      candidates.find((c) => c.fieldKey === "totalEquity")?.evidence?.refs,
    ).toContain("p2");
    expect(() => forFiling(raw, getFormMapping("AOC-4"), "2023-24")).toThrow();
  },
);
