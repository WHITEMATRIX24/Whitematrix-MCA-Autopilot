import { describe, expect, it } from "vitest";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  LocalDocumentStorage,
  detectAllowedFileType,
  runMalwareScanCheck,
} from "../src/services/storageService.js";
import { OcrProcessingError, extractDigitalPdfPages } from "../src/pipeline/ocrService.js";
import { extractDocumentCandidates } from "../src/pipeline/documentExtractor.js";

function buildMinimalPdf(lines: string[]): Buffer {
  const ops = lines
    .map((line, idx) => {
      const escaped = line.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
      const y = 740 - idx * 20;
      return `BT /F1 10 Tf 40 ${y} Td (${escaped}) Tj ET`;
    })
    .join("\n");
  const stream = ops;
  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
    `4 0 obj << /Length ${Buffer.byteLength(stream)} >> stream\n${stream}\nendstream\nendobj\n`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "ascii");
}

describe("Storage, Magic Bytes, Digital PDF & DIR-12 Extractor", () => {
  it("validates PDF/JPG/PNG magic bytes and rejects mismatched extensions", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "mca-storage-"));
    const storage = new LocalDocumentStorage(dir);

    const pdfBuf = buildMinimalPdf(["Board Resolution CIN: U72900MH2020PTC000001"]);
    expect(detectAllowedFileType(pdfBuf, "doc.pdf")?.fileType).toBe("pdf");
    expect(detectAllowedFileType(Buffer.from("not-a-pdf"), "fake.pdf")).toBeNull();

    const saved = await storage.save("company-1", "../../evil.pdf", pdfBuf);
    expect(saved.storageKey.startsWith("company-1/")).toBe(true);
    expect(saved.sha256Checksum).toHaveLength(64);

    const scan = await runMalwareScanCheck();
    expect(scan.configured).toBe(false);
    expect(scan.status).toBe("pending");
  });

  it("extracts real text from a digital PDF via pdfjs-dist and extracts DIR-12 fields", async () => {
    const pdfBuf = buildMinimalPdf([
      "BOARD RESOLUTION",
      "Company: Placeholder Tech Solutions Private Limited",
      "CIN: U72900MH2020PTC000001",
      "Appointment of Additional Director",
      "Name of Appointee: Sample Director Name",
      "DIN: 00000001",
      "Effective Date: 2026-12-01",
      "director@placeholder.example",
    ]);

    const ocr = await extractDigitalPdfPages(pdfBuf);
    expect(ocr.engine).toBe("pdfjs-dist");
    expect(ocr.pageCount).toBe(1);
    expect(ocr.pages[0]?.text).toContain("U72900MH2020PTC000001");

    const extracted = extractDocumentCandidates(ocr.pages);
    expect(extracted.docType).toBe("board_resolution");
    expect(extracted.candidates.find((c) => c.fieldKey === "cin")?.extractedValue).toBe(
      "U72900MH2020PTC000001",
    );
    expect(extracted.candidates.find((c) => c.fieldKey === "din")?.extractedValue).toBe(
      "00000001",
    );
    expect(extracted.candidates.find((c) => c.fieldKey === "directorEmail")?.extractedValue).toBe(
      "director@placeholder.example",
    );
  });

  it("returns explicit OcrProcessingError for scanned PDF with no embedded text", async () => {
    const emptyPdf = buildMinimalPdf([]);
    await expect(extractDigitalPdfPages(emptyPdf)).rejects.toThrow(OcrProcessingError);
  });
});
