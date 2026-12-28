import { createCanvas } from "@napi-rs/canvas";
import type {
  PDFPageProxy,
  TextContent,
} from "pdfjs-dist/types/src/display/api.js";

export type LayoutItem = {
  x: number;
  y: number;
  width: number;
  text: string;
  mark?: number;
};

// Scale to a common page width; labels anchor all subsequent lookups.
export async function pdfLayout(
  page: PDFPageProxy,
  content: TextContent,
): Promise<LayoutItem[]> {
  const scale = 600 / page.getViewport({ scale: 1 }).width;
  const viewport = page.getViewport({ scale });
  if (viewport.height > 1500 || viewport.rotation !== 0) return [];
  const items = content.items.flatMap((item) => {
    if (!("str" in item) || !item.str.trim()) return [];
    const [x, y] = viewport.convertToViewportPoint(
      item.transform[4],
      item.transform[5],
    );
    return [{ x, y, width: item.width * scale, text: item.str.trim() }];
  });
  const choices: LayoutItem[] = items.filter((b) =>
    /^(Yes|No|Not Applicable)$/i.test(b.text),
  );
  if (choices.length >= 2) {
    // Flattened radio dots are graphics, absent from PDF.js text and form widgets.
    const density = 3,
      high = page.getViewport({ scale: scale * density });
    const canvas = createCanvas(Math.ceil(high.width), Math.ceil(high.height));
    await page.render({
      canvas: canvas as unknown as HTMLCanvasElement,
      viewport: high,
    }).promise;
    const ctx = canvas.getContext("2d");
    for (const b of choices) {
      const pixels = ctx.getImageData(
        Math.round((b.x - 9) * density),
        Math.round((b.y - 5.5) * density),
        12,
        12,
      ).data;
      let dark = 0;
      for (let j = 0; j < pixels.length; j += 4)
        if (pixels[j] < 110 && pixels[j + 3] > 200) dark++;
      b.mark = dark / 144;
    }
  }
  return items;
}
