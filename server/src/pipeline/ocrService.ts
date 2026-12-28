import { readCsv } from "./table.js";
import { createRequire } from "node:module";
import { createCanvas } from "@napi-rs/canvas";
import { readOffice } from "./office.js";
import type { AllowedFileType } from "../services/storageService.js";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { createWorker } from "tesseract.js";

const { langPath } = createRequire(import.meta.url)("@tesseract.js-data/eng");
const startWorker = () => createWorker("eng", 1, { langPath, cacheMethod: "none" });

export interface ExtractedPageText {
  pageNumber: number;
  text: string;
  method: "pdf_text" | "office_text" | "tesseract_ocr";
}

export interface OcrResult {
  pageCount: number;
  pages: ExtractedPageText[];
  engine: string;
}

export class OcrProcessingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OcrProcessingError";
  }
}

export async function extractDigitalPdfPages(buffer: Buffer): Promise<OcrResult> {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableFontFace: true,
  });

  const pdfDoc = await loadingTask.promise;
  const pageCount = pdfDoc.numPages;
  const pages: ExtractedPageText[] = [];
  let worker: Awaited<ReturnType<typeof startWorker>> | undefined;
  try {
    for (let i = 1; i <= pageCount; i++) {
      const page = await pdfDoc.getPage(i);
      const content = await page.getTextContent();
      let text = content.items.map(item => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("").trim();
      let method: ExtractedPageText["method"] = "pdf_text";
      if (!text) {
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({scale: Math.min(3, 3200 / Math.max(base.width, base.height))});
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
        const ctx = canvas.getContext("2d");
        if (ctx.getImageData(0,0,canvas.width,canvas.height).data.some(v => v < 230)) {
          worker ??= await startWorker();
          text = (await worker.recognize(canvas.toBuffer("image/png"))).data.text.trim();
          method = "tesseract_ocr";
        }
      }
      pages.push({pageNumber:i, text, method});
      page.cleanup();
    }
    if (!pages.some(p => p.text)) throw new OcrProcessingError("No readable PDF text.");
    return { pageCount, pages, engine: worker ? "pdfjs-dist + tesseract.js" : "pdfjs-dist" };
  } finally {
    await worker?.terminate();
    await loadingTask.destroy();
  }
}

export async function ocrImageBuffer(buffer: Buffer): Promise<OcrResult> {
  const worker = await startWorker();
  try {
    const {
      data: { text },
    } = await worker.recognize(buffer);
    const cleaned = text.trim();
    if (!cleaned) {
      throw new OcrProcessingError("OCR completed but no legible text was detected in the image.");
    }
    return {
      pageCount: 1,
      pages: [{ pageNumber: 1, text: cleaned, method: "tesseract_ocr" }],
      engine: "tesseract.js",
    };
  } finally {
    await worker.terminate();
  }
}

export async function processDocumentContent(
  buffer: Buffer,
  fileType: AllowedFileType,
): Promise<OcrResult> {
  if (fileType === "csv") return readCsv(buffer);
  if (fileType === "docx" || fileType === "xlsx") return readOffice(buffer, fileType);
  if (fileType === "pdf") {
    return extractDigitalPdfPages(buffer);
  }
  return ocrImageBuffer(buffer);
}
