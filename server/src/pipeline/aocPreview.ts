import { getFormMapping } from "@mca-autopilot/schemas";
import { processDocumentContent } from "./ocrService.js";
import { extractDocumentCandidates } from "./documentExtractor.js";
import { enrich } from "./python.js";
import { forFiling } from "./annualExtraction.js";

// Caller checks file type and malware status first. Never choose between competing identities.
export async function identifyFiling(buffer: Buffer) {
  const { pages } = await processDocumentContent(buffer, "pdf");
  if (
    !/\bForm\s+(?:No\.?\s*)?AOC[- ]4\b/i.test(
      pages[0]?.text.slice(0, 1200) ?? "",
    )
  )
    throw Error("Expected an AOC-4 form.");
  const raw = extractDocumentCandidates(pages);
  await enrich(raw, pages, "pdf", buffer, "");
  const { candidates } = forFiling(raw, getFormMapping("AOC-4"));
  function unique(key: string) {
    const values = new Set(
      candidates.filter((c) => c.fieldKey === key).map((c) => c.extractedValue),
    );
    if (values.size > 1)
      throw Error(
        "Multiple values found for " +
          key +
          ". Check the document before uploading.",
      );
    return [...values][0] ?? "";
  }
  return {
    name: unique("companyName"),
    cin: unique("cin"),
    registeredAddress: unique("registeredOffice"),
    year: unique("financialYear"),
  };
}
