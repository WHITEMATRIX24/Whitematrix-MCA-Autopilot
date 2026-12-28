import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import { createRequire } from "node:module";
import { createWorker } from "tesseract.js";
import {
  detectOcrHazards,
  preprocessCanvasForOcr,
} from "../src/pipeline/ocrPreprocess.js";

const { langPath } = createRequire(import.meta.url)("@tesseract.js-data/eng");

describe("Phase 3 — OCR Preprocessing, Hazard Flagging & Benchmark", () => {
  it("flags OCR confusion hazards in CIN, DIN, and broken decimals without silently correcting", () => {
    const warnings = detectOcrHazards(
      "CIN: U729OOMH2020PTC000001 DIN: 0000OO01 Amount 125 , 00",
    );
    expect(warnings.some((w) => w.includes("CIN"))).toBe(true);
    expect(warnings.some((w) => w.includes("DIN"))).toBe(true);
    expect(warnings.some((w) => w.includes("decimal"))).toBe(true);

    const cleanWarnings = detectOcrHazards(
      "CIN: U72900MH2020PTC000001 DIN: 00000001 Amount 125.00",
    );
    expect(cleanWarnings).toEqual([]);
  });

  it("preprocesses a low-contrast synthetic financial image and runs real tesseract.js OCR", async () => {
    const canvas = createCanvas(900, 220);
    const ctx = canvas.getContext("2d");
    // Low-contrast background/foreground simulating faded scan
    ctx.fillStyle = "#e2e2e2";
    ctx.fillRect(0, 0, 900, 220);
    ctx.fillStyle = "#525252";
    ctx.font = "bold 30px sans-serif";
    ctx.fillText("CIN: U72900MH2020PTC000001", 30, 70);
    ctx.fillText("DIN: 00000001", 30, 125);
    ctx.fillText("Total Assets: 12500000", 30, 180);

    const preprocessed = preprocessCanvasForOcr(canvas);
    expect(preprocessed.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    const t0 = performance.now();
    const worker = await createWorker("eng", 1, { langPath, cacheMethod: "none" });
    try {
      const {
        data: { text },
      } = await worker.recognize(preprocessed);
      const elapsedMs = Math.round(performance.now() - t0);
      console.log(`[OCR Benchmark] tesseract.js (preprocessed): ${elapsedMs}ms`);
      expect(text).toContain("U72900MH2020PTC000001");
      expect(text).toContain("12500000");
    } finally {
      await worker.terminate();
    }
  }, 30000);
});
