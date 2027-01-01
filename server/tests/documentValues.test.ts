import { expect, it } from "vitest";
import { getFormMapping } from "@mca-autopilot/schemas";
import { otherFormValues } from "../src/pipeline/annualExtraction.js";
import { extractDocumentCandidates } from "../src/pipeline/documentExtractor.js";
import { enrich } from "../src/pipeline/python.js";
import { strToU8, zipSync } from "fflate";
import { readOffice } from "../src/pipeline/office.js";
import { readCsv } from "../src/pipeline/table.js";
import { INVENTORY_ID_TO_KEY } from "../src/services/aocCoverage.js";

const page = (text: string) => [{ pageNumber: 1, text, method: "pdf_text" as const }];

it("keeps company details that only the full AOC-4 field list knows", () => {
  const { pages } = readCsv(Buffer.from('Field,Value\nAuthorised Capital,"Rs. 20,00,000"\nNumber of Members,2\nTurnover,500'));
  const rows = otherFormValues(extractDocumentCandidates(pages), getFormMapping("AOC-4"), "2025-26");
  expect(rows.map((r) => [r.inventoryId, r.value])).toEqual([[3, "2"], [2, "2000000"]]);
});

it("does not read a sentence as the registered office", () => {
  const find = (text: string) => extractDocumentCandidates(page(text)).candidates.filter((c) => c.fieldKey === "registeredOffice").map((c) => c.extractedValue);
  expect(find("held at the registered office of the Company.\nregistered office is open")).toEqual([]);
  expect(find("Registered Office: 12 MG Road")).toEqual(["12 MG Road"]);
});

it("links the firm's and the member's numbers to their own boxes", () => {
  expect([INVENTORY_ID_TO_KEY[47], INVENTORY_ID_TO_KEY[58]]).toEqual(["auditorFrn", "membershipNumber"]);
});

it("says why a workbook could not be read", async () => {
  const pages = page("x");
  const { execFileSync } = await import("node:child_process");
  const workbook = execFileSync("../backend/.venv/bin/python", ["-c", `
import sys,io
from openpyxl import Workbook
w=Workbook();s=w.active
for r in (["Balance Sheet as at 31 March 2022"],["Particulars","31 March 2022"],["Share capital",5]):s.append(r)
b=io.BytesIO();w.save(b);sys.stdout.buffer.write(b.getvalue())`]);
  await expect(enrich(extractDocumentCandidates(pages), pages, "xlsx", workbook, "2025-26")).rejects.toThrow("no column is headed with the year ended 31 March 2026");
});

it("shows symbols stored as codes in Word and Excel files", () => {
  const xml = `<document><body><p><r><t>A &amp; B (&#8377; &#x20B9;) &lt;1 &quot;x&quot; &amp;#65;</t></r></p></body></document>`;
  expect(readOffice(Buffer.from(zipSync({ "word/document.xml": strToU8(xml) })), "docx").pages[0].text).toBe('A & B (₹ ₹) <1 "x" &#65;');
});
