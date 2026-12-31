import { createCanvas, type Canvas } from "@napi-rs/canvas";
import type { Worker } from "tesseract.js";

/** Isolate saturated ink from the printed report before deskewing a stamp. */
function stampCrop(source: Canvas) {
  const { width, height } = source;
  const data = source.getContext("2d").getImageData(0, 0, width, height).data;
  const mask = new Uint8Array(width * height);
  let left = width, top = height, right = 0, bottom = 0, count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const red = data[i], green = data[i + 1], blue = data[i + 2];
      if (data[i + 3] < 128 || Math.max(red, green, blue) - Math.min(red, green, blue) < 44 ||
          Math.min(red, green, blue) > 200) continue;
      mask[y * width + x] = 1;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
      count++;
    }
  }
  if (count < 200 || count > width * height * 0.12) return null;
  const cropWidth = right - left + 1, cropHeight = bottom - top + 1;
  if (cropWidth < 50 || cropHeight < 16 || cropWidth * cropHeight > width * height * 0.6) return null;
  const crop = createCanvas(cropWidth, cropHeight);
  const ctx = crop.getContext("2d");
  const bitmap = ctx.createImageData(cropWidth, cropHeight);
  bitmap.data.fill(255);
  for (let y = 0; y < cropHeight; y++) {
    for (let x = 0; x < cropWidth; x++) {
      if (!mask[(top + y) * width + left + x]) continue;
      const i = (y * cropWidth + x) * 4;
      bitmap.data[i] = bitmap.data[i + 1] = bitmap.data[i + 2] = 0;
    }
  }
  ctx.putImageData(bitmap, 0, 0);
  return crop;
}

export async function readAuditorStamp(source: Canvas, worker: Worker): Promise<string[]> {
  const crop = stampCrop(source);
  if (!crop) return [];
  const side = Math.ceil(Math.hypot(crop.width, crop.height)) + 30;
  const readings = new Set<string>();
  for (const degrees of [0, 30, -30, 45, -45]) {
    const canvas = createCanvas(side, side);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, side, side);
    ctx.translate(side / 2, side / 2);
    ctx.rotate(degrees * Math.PI / 180);
    ctx.drawImage(crop, -crop.width / 2, -crop.height / 2);
    const { data } = await worker.recognize(canvas.toBuffer("image/png"));
    if (/membership\s*(?:number|no\.?)/i.test(data.text)) readings.add(data.text.trim());
  }
  return [...readings];
}
