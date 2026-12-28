import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { ExtractedPageText } from "./ocrService.js";
import type { DocumentExtractionOutput } from "./documentExtractor.js";
import { suggest } from "./mapping.js";

const evidence = z
  .array(
    z.object({
      field: z.string().nullable(),
      label: z.string(),
      raw: z.string(),
      value: z.string(),
      page: z.number().int(),
      location: z.string(),
      unit: z.string().nullable(),
      period: z.string().nullable(),
      formula: z.string().nullable(),
    }),
  )
  .max(5000);

export async function enrich(
  output: DocumentExtractionOutput,
  pages: ExtractedPageText[],
  type: string,
  buffer: Buffer,
  year: string,
) {
  const office = type === "xlsx" || type === "docx";
  const backend = fileURLToPath(new URL("../../../backend/", import.meta.url));
  const rows = await new Promise<z.infer<typeof evidence>>(
    (resolve, reject) => {
      const child = execFile(
        process.env.MCA_PYTHON || backend + ".venv/bin/python",
        ["-I", backend + "app/pipeline/evidence.py", type, year],
        {
          env: { PATH: "/usr/bin:/bin" },
          timeout: 30000,
          maxBuffer: 4 * 1024 * 1024,
        },
        (err, out) => {
          try {
            if (err) throw err;
            resolve(evidence.parse(JSON.parse(out)));
          } catch {
            reject(
              Error(
                "Python extraction failed. Check dependencies, year headings, units and cached formulas.",
              ),
            );
          }
        },
      );
      child.stdin!.on("error", () =>
        reject(Error("Python engine unavailable.")),
      );
      child.stdin!.end(office ? buffer : JSON.stringify(pages));
    },
  );
  const unknown = rows.filter(
    (r) =>
      type === "xlsx" &&
      !r.field &&
      r.period === year &&
      /^-?\d+(\.\d+)?$/.test(r.value) &&
      /^[a-zA-Z &()-]{2,70}$/.test(r.label),
  );
  const suggestions = await suggest(unknown.map((r) => r.label));
  const known = new Set(rows.map((r) => r.field).filter(Boolean));
  // A flattened comparative workbook must never reintroduce prior-year amounts.
  output.candidates = output.candidates.filter(
    (c) => !known.has(c.fieldKey) && (type !== "xlsx" || c.fieldKey === "cin"),
  );
  for (const row of rows) {
    const fieldKey = row.field ?? suggestions.get(unknown.indexOf(row));
    if (!fieldKey) continue;
    const method = row.field ? "python-v1" : "openai-label-v1";
    output.candidates.push({
      fieldKey,
      fieldLabel: row.label,
      section: "AOC-4",
      extractedValue: row.value,
      sourcePage: row.page,
      confidenceScore: !row.field
        ? 0.45
        : pages[row.page - 1]?.method === "tesseract_ocr"
          ? 0.65
          : 0.9,
      evidenceSnippet:
        row.location +
        " · " +
        row.label +
        ": " +
        row.raw +
        (row.unit ? " " + row.unit : ""),
      evidence: {
        ...row,
        method,
        model: row.field ? null : process.env.OPENAI_MODEL || "gpt-4.1-mini",
      },
    });
  }
  return {
    unmapped: unknown
      .filter((_, i) => !suggestions.has(i))
      .map((r) => r.location),
    suggestions: suggestions.size,
  };
}
