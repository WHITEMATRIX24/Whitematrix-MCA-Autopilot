import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";

/**
 * Deterministic grayscale + contrast-stretch preprocessing for scanned PDFs and images.
 * Improves Tesseract legibility on low-contrast scans without altering source files.
 */
export function preprocessCanvasForOcr(source: Canvas): Buffer {
  const { width, height } = source;
  const out = createCanvas(width, height);
  const sCtx = source.getContext("2d");
  const oCtx = out.getContext("2d");

  const img = sCtx.getImageData(0, 0, width, height);
  const data = img.data;

  // First pass: grayscale luminance & min/max stretch bounds
  let minLum = 255;
  let maxLum = 0;
  const lums = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    lums[p] = lum;
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;
  }

  const range = Math.max(1, maxLum - minLum);
  const shouldStretch = range < 220;

  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    let val = lums[p];
    if (shouldStretch) {
      val = Math.round(((val - minLum) * 255) / range);
    }
    // Gentle sharpening threshold push for near-white background
    if (val > 225) val = 255;
    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
    data[i + 3] = 255;
  }

  oCtx.putImageData(img, 0, 0);
  return out.toBuffer("image/png");
}

export async function preprocessImageBufferForOcr(buffer: Buffer): Promise<Buffer> {
  const img = await loadImage(buffer);
  const maxDim = 3200;
  const scale =
    Math.max(img.width, img.height) < 1200
      ? Math.min(2, maxDim / Math.max(img.width, img.height))
      : Math.min(1, maxDim / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return preprocessCanvasForOcr(canvas);
}

/**
 * Flags likely OCR character-confusion hazards (0/O, 1/I, 5/S, broken decimals)
 * WITHOUT silently correcting them.
 */
export function detectOcrHazards(text: string): string[] {
  const warnings: string[] = [];

  if (/\b[UL][0-9OIlS]{5}[A-Z]{2}[0-9OIlS]{4}[A-Z]{3}[0-9OIlS]{6}\b/.test(text)) {
    const suspects = text.match(/\b[UL][0-9OIlS]{5}[A-Z]{2}[0-9OIlS]{4}[A-Z]{3}[0-9OIlS]{6}\b/g) ?? [];
    for (const s of suspects) {
      if (!/^[UL]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/.test(s)) {
        warnings.push(`Potential OCR confusion in CIN "${s}" (check 0/O, 1/I, 5/S).`);
      }
    }
  }

  const dinSuspects = text.match(/\bDIN\s*[:#-]?\s*([0-9OIlS]{8})\b/gi) ?? [];
  for (const raw of dinSuspects) {
    const token = raw.replace(/^DIN\s*[:#-]?\s*/i, "");
    if (!/^\d{8}$/.test(token)) {
      warnings.push(`Potential OCR confusion in DIN "${token}" (check 0/O, 1/I, 5/S).`);
    }
  }

  if (/\d+(?:\s+[.,]|[.,]\s+)\s*\d{2}\b/.test(text)) {
    warnings.push("Suspicious whitespace around decimal/comma in numeric amount.");
  }

  return warnings;
}
