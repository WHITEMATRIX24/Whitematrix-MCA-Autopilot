import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { ExtractedPageText } from "./ocrService.js";
import type { DocumentExtractionOutput } from "./documentExtractor.js";
import { getFormMapping } from "@mca-autopilot/schemas";
import {
  getAiMode,
  getAiModel,
  type ExternalAiAuthorization,
} from "../services/aiService.js";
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
      inventoryId: z.number().int().min(1).max(564).optional(),
      warning: z.string().optional(),
      origin: z.string().optional(),
      refs: z.string().optional(),
      previous: z.string().nullable().optional(),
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
  aiAuth: ExternalAiAuthorization = { dataClassification: "confidential" },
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
        (err, out, problem) => {
          try {
            if (err) throw err;
            resolve(evidence.parse(JSON.parse(out)));
          } catch {
            reject(
              Error(
                // Only messages written for the user; anything else may quote internals.
                /^REASON: (.+)$/m.exec(problem)?.[1] ??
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
  const suggestions = await suggest(
    unknown.map((r) => r.label),
    fetch,
    aiAuth,
  );
  const known = new Set(rows.map((r) => r.field).filter(Boolean));
  if (known.has("maskedCompanyEmail")) known.add("companyEmail");
  // A flattened comparative workbook must never reintroduce prior-year amounts.
  const structured = rows.some(r => r.origin);
  if (rows.some(r=>r.origin==="word") && known.has("auditorOpinion") && known.has("boardMeetingCount"))
    output.docType="annual_report";
  if (rows.some(r=>r.origin==="statement") && known.has("totalAssets") && known.has("totalIncome"))
    output.docType="financial_statement";
  output.candidates = output.candidates.filter(
    (c) => !structured && !known.has(c.fieldKey) && (type !== "xlsx" || c.fieldKey === "cin"),
  );
  const aiMode = getAiMode();
  const aiModel = aiMode === "none" ? null : getAiModel(aiMode);
  for (const row of rows) {
    const fieldKey = row.field ?? suggestions.get(unknown.indexOf(row));
    if (!fieldKey) continue;
    const method = row.origin ? row.origin + "-v1" : row.refs
      ? "aoc-layout-v1"
      : row.field
        ? "python-v1"
        : aiMode === "gemini"
          ? "gemini-label-v1"
          : "openai-label-v1";
    const pageWarnings = pages[row.page - 1]?.ocrWarnings ?? [];
    const combinedWarning = [row.warning, ...pageWarnings].filter(Boolean).join(" · ");
    output.candidates.push({
      fieldKey,
      fieldLabel: row.label,
      section: "AOC-4",
      extractedValue: row.value,
      sourcePage: row.page,
      confidenceScore: combinedWarning ? 0.5 : !row.field
        ? 0.45
        : row.refs &&
            (row.formula || ["directorDin", "serviceCode"].includes(fieldKey))
          ? 0.65
          : pages[row.page - 1]?.method === "tesseract_ocr"
            ? 0.65
            : 0.9,
      evidenceSnippet:
        (combinedWarning ? combinedWarning + " · " : "") + row.location +
        " · " +
        row.label +
        ": " +
        row.raw +
        (row.unit ? " " + row.unit : "") +
        (row.previous ? " · Previous: " + row.previous : ""),
      evidence: {
        ...row,
        currency: row.unit === "inr" ? "INR" : null,
        ocrWarnings: pageWarnings.length ? pageWarnings.join(" · ") : null,
        method,
        model: row.field ? null : aiModel,
      },
    });
  }
  const mapped = new Set(getFormMapping("AOC-4").fields.map((f) => f.fieldKey));
  return {
    supplemental: rows.filter((r) => r.refs && r.field && !mapped.has(r.field)),
    unmapped: unknown
      .filter((_, i) => !suggestions.has(i))
      .map((r) => r.location),
    suggestions: suggestions.size,
  };
}
