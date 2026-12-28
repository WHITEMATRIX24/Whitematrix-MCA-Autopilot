import { readFileSync, writeFileSync } from "node:fs";
import { catalogVersion, formCatalog, listFormProfiles } from "@mca-autopilot/schemas";

const file=new URL("../FILING_COVERAGE.md",import.meta.url);
const heading="## Per-form coverage";
const preface=readFileSync(file,"utf8").split(heading)[0].trimEnd();
const profiles=listFormProfiles();
const tested=new Set(["AOC-4","MGT-7","MGT-7A","DIR-12"]);
const rows=[preface,"",heading,"",
  "Registry `"+catalogVersion+"`. Counts describe supported review fields only. Mock results refer to isolated tests, never a live portal session. Directory entries are references and may include historical services.",
  "", "Regenerate after building schemas and running the suites with `node scripts/filing-coverage.mjs`.","","| Entity | Registered form and source | Profile version | Extraction | Validation | Autofill mapped | Mock-tested | Live MCA verified |",
  "|---|---|---|---|---|---|---|---|"];
const seen=new Set();
for (const entry of formCatalog) {
  if (seen.has(entry.formType)) throw new Error("Duplicate form "+entry.formType);
  seen.add(entry.formType);
  const p=profiles.find(f=>f.formType===entry.formType);
  const known=p && tested.has(p.formType);
  const pilot=known && p.formType==="DIR-12";
  const extraction=pilot?"Pilot":known?"Partial ("+p.fields.length+" review fields)":"No";
  rows.push("| "+[entry.entity,"["+entry.formType+"]("+entry.source+")",p?.formVersion??"Directory only",
    extraction,known?"Partial":"No",pilot?"Local fixture only":"No",
    pilot?"Local DOM and API":known?"Labels, schema, API, write blocking":"No","No"].join(" | ")+" |");
}
for(const p of profiles) if (!seen.has(p.formType)) throw new Error("Profile missing from directory "+p.formType);
const report=rows.join("\n")+"\n";
if(process.argv.includes("--check")) {
  if (report!==readFileSync(file,"utf8")) throw new Error("Regenerate FILING_COVERAGE.md");
} else writeFileSync(file,report);
console.log(formCatalog.length+" entries, "+profiles.length+" profiles");
