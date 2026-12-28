// Offline evaluation. The reference is read only after running the filing pipeline.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { getFormMapping, validateFormPayload } from "@mca-autopilot/schemas";
import { processDocumentContent } from "../src/pipeline/ocrService.js";
import { extractDocumentCandidates } from "../src/pipeline/documentExtractor.js";
import { enrich } from "../src/pipeline/python.js";
import { forFiling } from "../src/pipeline/annualExtraction.js";

const [pdf, baseline, destination] = process.argv.slice(2);
if (!destination)
  throw Error("Expected PDF, reference JSON and new result path");
process.env.ENABLE_LABEL_MAPPING = "false";
const buffer = readFileSync(pdf);
const { pages } = await processDocumentContent(buffer, "pdf");
const raw = extractDocumentCandidates(pages);
const { supplemental } = await enrich(raw, pages, "pdf", buffer, "");
const mapping = getFormMapping("AOC-4");
const { candidates } = forFiling(raw, mapping);
type Field = {
  key: string;
  status: string;
  pages: number[];
  reference: string;
  output: string | null;
};
const reference: { sha256: string; fields: Field[]; formVersion: string } =
  JSON.parse(readFileSync(baseline, "utf8"));
const sha256 = createHash("sha256").update(buffer).digest("hex");
if (
  sha256 !== reference.sha256 ||
  reference.formVersion !== mapping.formVersion
)
  throw Error("Wrong document or schema version");
function canonical(key: string, value: string) {
  const s = value.trim().replace(/\s+/g, " ").replace(/^−/, "-");
  if (key === "statementNature" && /^adopted financial statements$/i.test(s))
    return "Adopted";
  if (key === "csrApplicability" && /^not applicable$/i.test(s)) return "None";
  if (
    /^-?[0-9,]+(\.\d+)?$/.test(s) &&
    !["directorDin", "membershipNumber", "serviceCode"].includes(key)
  )
    return s
      .replaceAll(",", "")
      .replace(/(\.\d*?)0+$/, "$1")
      .replace(/\.$/, "");
  return s.replace(/^(\d\d)\/(\d\d)\/(\d{4})$/, "$3-$2-$1");
}
const fields = reference.fields.map((f) => {
  const matches = candidates.filter((c) => c.fieldKey === f.key);
  const values = [...new Set(matches.map((c) => c.extractedValue))];
  const group = ["Match", "Partial", "Missed"].includes(f.status)
    ? "direct"
    : f.status === "Derived"
      ? "derived"
      : "excluded";
  const exact = (v: string) =>
    canonical(f.key, v) === canonical(f.key, f.reference);
  const issues = values.flatMap(
    (value) =>
      validateFormPayload(
        "AOC-4",
        { [f.key]: value },
        mapping.formVersion,
        true,
      ).issues,
  );
  return {
    ...f,
    group,
    values,
    issues,
    before: !!f.output && exact(f.output),
    after: values.length === 1 && exact(values[0]),
    source: matches.some(
      (c) => f.pages.includes(c.sourcePage) && c.evidenceSnippet,
    ),
  };
});
const scores = ["direct", "derived"].map((group) => {
  const rows = fields.filter((r) => r.group === group);
  return {
    group,
    total: rows.length,
    before: rows.filter((r) => r.before).length,
    after: rows.filter((r) => r.after).length,
    withSource: rows.filter((r) => r.after && r.source).length,
  };
});
console.log(scores);
writeFileSync(
  destination,
  JSON.stringify(
    {
      sha256,
      formVersion: mapping.formVersion,
      methods: pages.map((p) => p.method),
      scores,
      fields,
      candidates,
      supplemental,
    },
    null,
    2,
  ),
  { mode: 0o600, flag: "wx" },
);
