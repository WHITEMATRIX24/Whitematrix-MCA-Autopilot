import {pdfLayout,type LayoutItem} from "./pdfLayout.js";
import { readCsv } from "./table.js";
import { createRequire } from "node:module";
import { createCanvas } from "@napi-rs/canvas";
import { readOffice } from "./office.js";
import type { AllowedFileType } from "../services/storageService.js";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { createWorker } from "tesseract.js";
import { readAuditorStamp } from "./auditorStamp.js";
import {
  detectOcrHazards,
  preprocessCanvasForOcr,
  preprocessImageBufferForOcr,
} from "./ocrPreprocess.js";

const { langPath } = createRequire(import.meta.url)("@tesseract.js-data/eng");
const startWorker = () => createWorker("eng", 1, { langPath, cacheMethod: "none" });

export interface ExtractedPageText {
  layout?:LayoutItem[];
  pageNumber: number;
  text: string;
  method: "pdf_text" | "office_text" | "tesseract_ocr";
  ocrWarnings?: string[];
  auditorStampText?: string[];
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
    wasmUrl: createRequire(import.meta.url).resolve("pdfjs-dist/wasm/jbig2.wasm").replace(/jbig2\.wasm$/, ""),
    useSystemFonts: true,
    disableFontFace: true,
  });

  let pdfDoc: Awaited<typeof loadingTask.promise>;
  try {
    pdfDoc = await loadingTask.promise;
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    const msg = err instanceof Error ? err.message : "";
    if (name === "PasswordException" || /password|encrypted/i.test(msg)) {
      throw new OcrProcessingError(
        "PDF is password-protected or encrypted. Remove encryption and re-upload.",
      );
    }
    throw new OcrProcessingError(
      "PDF file is corrupted or unreadable. Verify the file and re-upload.",
    );
  }
  const pageCount = pdfDoc.numPages;
  const pages: ExtractedPageText[] = [];
  let worker: Awaited<ReturnType<typeof startWorker>> | undefined;
  try {
    for (let i = 1; i <= pageCount; i++) {
      const page = await pdfDoc.getPage(i);
      const content = await page.getTextContent();
      let text = content.items.map(item => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("").trim();
      let method: ExtractedPageText["method"] = "pdf_text";
      let auditorStampText: string[] | undefined;
      if (!text) {
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({scale: Math.min(3, 3200 / Math.max(base.width, base.height))});
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
        const ctx = canvas.getContext("2d");
        if (ctx.getImageData(0,0,canvas.width,canvas.height).data.some(v => v < 230)) {
          worker ??= await startWorker();
          const preprocessed = preprocessCanvasForOcr(canvas);
          text = (await worker.recognize(preprocessed)).data.text.trim();
          method = "tesseract_ocr";
          if (/\bUDIN\b/i.test(text) && !/membership\s*(?:number|no\.?)\s*[:.]?\s*\d{5,8}\b/i.test(text)) {
            try {
              auditorStampText = await readAuditorStamp(canvas, worker);
            } catch (error) {
              // Supplemental OCR must not discard the text already read from the page.
              console.warn("Auditor stamp OCR failed on page", i, error instanceof Error ? error.name : "Error");
            }
          }
        }
      }
      const form = i===1 ? text : pages[0].text;
      const layout = method==="pdf_text" && /Form\s+(?:No\.?\s*)?AOC[- ]4\b/i.test(form) ? await pdfLayout(page,content) : undefined;
      const ocrWarnings = method === "tesseract_ocr" ? detectOcrHazards(text) : undefined;
      pages.push({pageNumber:i, text, method, layout, ...(auditorStampText?.length ? { auditorStampText } : {}), ...(ocrWarnings?.length ? { ocrWarnings } : {})});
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
    const preprocessed = await preprocessImageBufferForOcr(buffer);
    const {
      data: { text },
    } = await worker.recognize(preprocessed);
    const cleaned = text.trim();
    if (!cleaned) {
      throw new OcrProcessingError("OCR completed but no legible text was detected in the image.");
    }
    const ocrWarnings = detectOcrHazards(cleaned);
    return {
      pageCount: 1,
      pages: [
        {
          pageNumber: 1,
          text: cleaned,
          method: "tesseract_ocr",
          ...(ocrWarnings.length ? { ocrWarnings } : {}),
        },
      ],
      engine: "tesseract.js (preprocessed)",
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
