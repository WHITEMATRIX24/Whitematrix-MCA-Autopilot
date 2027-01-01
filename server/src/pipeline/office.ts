import { tableText } from "./table.js";
import { unzipSync, strFromU8 } from "fflate";
import { XMLParser } from "fast-xml-parser";
import type { OcrResult } from "./ocrService.js";

export function readOffice(buffer: Buffer, type: "docx" | "xlsx"): OcrResult {
  let remaining = 16 * 1024 * 1024;
  const files = unzipSync(buffer, { filter(entry) {
    const wanted = type === "docx" ? entry.name === "word/document.xml"
      : /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/.test(entry.name);
    if (wanted && (remaining -= entry.originalSize) < 0) throw new Error("Office text exceeds 16 MB.");
    return wanted;
  }});
  const parser = new XMLParser({ removeNSPrefix: true, ignoreAttributes: false,
    parseTagValue: false, trimValues: false, processEntities: false });
  function read(name: string) {
    if (!files[name]) throw new Error("Missing Office document data.");
    const xml = strFromU8(files[name]);
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("Unsupported Office XML.");
    return parser.parse(xml);
  }
  const list = (v: any): any[] => v == null ? [] : Array.isArray(v) ? v : [v];
  function text(node: any): string {
    if (node == null) return "";
    if (typeof node !== "object") return String(node).replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos));/gi, (all, dec, hex, name) => {
      if (name) return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[name as string] ?? all;
      const code = dec ? Number(dec) : parseInt(hex, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : all;
    });
    if (Array.isArray(node)) return node.map(text).join("");
    return text(node.t ?? node.r ?? node["#text"] ?? "");
  }
  const sections: string[] = [];
  if (type === "docx") {
    const body = read("word/document.xml").document.body;
    const lines = list(body.p).map(text);
    for (const table of list(body.tbl)) for (const row of list(table.tr))
      lines.push(list(row.tc).map(cell => text(cell.p)).join(": "));
    sections.push(lines.join("\n"));
  } else {
    const key = "xl/sharedStrings.xml";
    const strings = files[key] ? list(read(key).sst.si).map(text) : [];
    for (const name of Object.keys(files).filter(n => n.includes("worksheets/")).sort((a,b) => a.localeCompare(b,"en",{numeric:true}))) {
      sections.push(tableText(list(read(name).worksheet.sheetData.row).map(row => {
        const values:string[] = [];
        for (const cell of list(row.c)) {
          const ref = String(cell["@_r"] ?? "").match(/^[A-Z]+/)?.[0];
          const index = ref ? [...ref].reduce((n,ch)=>n*26+ch.charCodeAt(0)-64,0)-1 : values.length;
          if (index > 16383) throw new Error("Invalid worksheet column.");
          values[index] = cell["@_t"] === "s" ? strings[Number(cell.v)] ?? "" : text(cell.is ?? cell.v);
        }
        return Array.from(values, v=>v ?? "");
      })));
    }
  }
  if (!sections.some(s => s.trim())) throw new Error("No readable Office text. Export as PDF for image OCR.");
  return { engine: "office-xml", pageCount: sections.length,
    pages: sections.map((text,i) => ({ text, pageNumber:i+1, method:"office_text" })) };
}
