import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import { zipSync,strToU8 } from "fflate";
import { processDocumentContent } from "../src/pipeline/ocrService.js";
import { classifyDocumentText,extractDocumentCandidates } from "../src/pipeline/documentExtractor.js";
import { detectAllowedFileType } from "../src/services/storageService.js";

describe("General MCA document intake",()=>{
  it.each([
    ["Memorandum of Association","moa"],["Articles of Association","aoa"],
    ["Annual Report","annual_report"],["Statement of Profit and Loss","profit_and_loss"],
    ["Certificate of Incorporation","incorporation_certificate"],["Balance Sheet","balance_sheet"],
    ["Form MGT-7A","previous_roc_filing"],["Register of directors","director_record"],
  ])("classifies %s",(text,type)=>{
    expect(classifyDocumentText([{text,pageNumber:1,method:"pdf_text"}]).docType).toBe(type);
  });
  it("retains competing DINs and quoted values, without inventing dates",async()=>{
    const result=await processDocumentContent(Buffer.from('DIN,Turnover,AGM Date\n00001234,"1,23,456",31/02/2025\n00005678,,20/07/2025'),"csv");
    const fields=extractDocumentCandidates(result.pages).candidates;
    expect(fields.map(f=>f.extractedValue)).toEqual(expect.arrayContaining(["00001234","00005678","1,23,456","2025-07-20"]));
    expect(fields.filter(f=>f.fieldKey==="agmDate")).toHaveLength(1);
  });
  it("reads DOCX paragraphs and XLSX shared strings with leading zeros",async()=>{
    const doc = Buffer.from(zipSync({"[Content_Types].xml":strToU8("<Types/>"),"word/document.xml":strToU8("<w:document><w:body><w:p><w:r><w:t>Auditor Name: Test Firm</w:t></w:r></w:p></w:body></w:document>")}));
    expect(detectAllowedFileType(doc,"test.docx")?.fileType).toBe("docx");
    const xls = Buffer.from(zipSync({"[Content_Types].xml":strToU8("<Types/>"),"xl/workbook.xml":strToU8("<workbook/>"),"xl/sharedStrings.xml":strToU8("<sst><si><t>DIN</t></si></sst>"),"xl/worksheets/sheet1.xml":strToU8('<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1"><v>00001234</v></c></row></sheetData></worksheet>')}));
    expect(detectAllowedFileType(xls,"test.xlsx")?.fileType).toBe("xlsx");
    expect(extractDocumentCandidates((await processDocumentContent(doc,"docx")).pages).candidates[0].extractedValue).toBe("Test Firm");
    expect(extractDocumentCandidates((await processDocumentContent(xls,"xlsx")).pages).candidates[0].extractedValue).toBe("00001234");
  });
  const canvas=createCanvas(1100,180);
  const ctx=canvas.getContext("2d");
  ctx.fillStyle="white";ctx.fillRect(0,0,1100,180);ctx.fillStyle="black";ctx.font="66px Arial";
  ctx.fillText("Turnover: 123456",55,112);
  it.each(["png","jpg","pdf"] as const)("runs local OCR on %s",async(type)=>{
    const jpeg=canvas.toBuffer("image/jpeg");
    let bytes=type==="png"?canvas.toBuffer("image/png"):jpeg;
    if(type==="pdf"){
      const draw="q 550 0 0 90 0 0 cm /Img Do Q";
      const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 550 90] /Resources << /XObject << /Img 4 0 R >> >> /Contents 5 0 R >>",
      "<< /Type /XObject /Subtype /Image /Width 1100 /Height 180 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+jpeg.length+" >>\nstream\n"+jpeg.toString("latin1")+"\nendstream",
      "<< /Length "+draw.length+" >>\nstream\n"+draw+"\nendstream"];
      let pdf="%PDF-1.4\n",xref="xref\n0 6\n0000000000 65535 f \n";
      objects.forEach((obj,i)=>{xref+=String(pdf.length).padStart(10,"0")+" 00000 n \n";pdf+=(i+1)+" 0 obj "+obj+" endobj\n";});
      bytes=Buffer.from(pdf+xref+"trailer << /Size 6 /Root 1 0 R >>\nstartxref\n"+pdf.length+"\n%%EOF","latin1");
    }
    const result=await processDocumentContent(bytes,type);
    expect(result.pages[0].method).toBe("tesseract_ocr");
    expect(result.pages[0].text).toContain("123456");
  },15000);
});

it("does not treat the next label as a missing field value",()=>{
  const result=extractDocumentCandidates([{text:"Auditor name:\nRegistered office: N/A\nDIN: 00000001\nDIN: 00000002",pageNumber:3,method:"pdf_text"}]);
  expect(result.candidates.map(c=>c.extractedValue)).toEqual(["00000001","00000002"]);
});
