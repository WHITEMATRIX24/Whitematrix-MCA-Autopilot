import { annualLabels, labels as documentLabels } from "@mca-autopilot/schemas";
import { parse } from "csv-parse/sync";
import type { OcrResult } from "./ocrService.js";

// Preserve cell positions. Recognize both key/value rows and horizontal registers.
export function tableText(rows: string[][]): string {
  const first = rows[0] ?? [];
  const labels = new Set([...Object.values(annualLabels),...Object.values(documentLabels),"name of director","date of appointment",
    "date of cessation","paid up capital","paid-up share capital","frn","financial year","fy","pan",
    "name of company","director email id","director identification number","date of agm","srn",
    "name of auditor","date of board meeting","registered office"].map(s=>s.toLowerCase()));
  // Preserve the ordered date column as one review item, including duplicate dates.
  // Do not derive the declared meeting count from a possibly incomplete register.
  const registers = first.flatMap((heading,index)=>{
    const match = /^(board|member|committee) meeting date$/i.exec(heading.trim());
    if (!match) return [];
    const values = rows.slice(1).map(row=>row[index]?.trim());
    if (!values.length || values.some(v=>!v || !/^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/.test(v))) return [];
    return [match[1]+" meeting dates: "+values.join(", ")];
  });
  if (registers.length) {
    const lines = rows.slice(1).map(row=>first.map((label,i)=>
      label.trim() && row[i]?.trim() ? label.trim()+": "+row[i].trim() : "").join("\n"));
    return [...registers,...lines].join("\n");
  }
  if (first.filter(s => labels.has(s.trim().toLowerCase())).length >= 2) {
    return rows.slice(1).map(row => first.map((label,i) =>
      label.trim() && row[i]?.trim() ? label.trim()+": "+row[i].trim() : "").join("\n")).join("\n");
  }
  return rows.map(row => row.map(s=>s.trim()).join(": ")).join("\n");
}

export function readCsv(buffer:Buffer): OcrResult {
  const rows: string[][] = parse(new TextDecoder("utf-8",{fatal:true}).decode(buffer),
    {bom:true,skip_empty_lines:true,trim:true,max_record_size:100000,relax_column_count:true});
  if (!rows.some(row => row.length > 1)) throw new Error("Expected comma-separated records.");
  const text = tableText(rows);
  if (!text.trim()) throw new Error("No readable CSV data.");
  return {engine:"csv",pageCount:1,pages:[{text,pageNumber:1,method:"office_text"}]};
}
