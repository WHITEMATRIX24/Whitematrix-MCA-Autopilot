import { useEffect, useState } from "react";
import { API_BASE, request } from "../api/client.js";
import type { ExtractionFieldItem } from "../types/workspace.js";

type Revision = {
  revision: number;
  trigger: string;
  automated: string[];
  pending: string[];
  snapshot: {
    year: string;
    values: Record<string, string>;
    reused: Record<string, string>;
  };
};
export function Checks({
  token,
  fields,
}: {
  token: string;
  fields: ExtractionFieldItem[];
}) {
  const url = API_BASE + "/filings/" + fields[0].filingId + "/checks";
  const [r, set] = useState<Revision | null>(),
    [message, notify] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    set(undefined);
    notify("");
    request(url, {
      headers: { Authorization: "Bearer " + token },
      signal: controller.signal,
    })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data) => {
        if (!controller.signal.aborted) set(data.current);
      })
      .catch(() => {
        if (!controller.signal.aborted) notify("Unable to load checks.");
      });
    return () => controller.abort();
  }, [url, fields, token]);
  if (r === undefined) return <p role="status" className="muted mt-4">{message || "Loading checks…"}</p>;
  if (!r) return null;
  return (
    <section id="package-review" className="ledger mt-4 space-y-3 p-6">
      <h2>
        Automatic checks for FY {r.snapshot.year}, revision {r.revision}
      </h2>
      <p role="status">
        {r.automated.length ? `${r.automated.length} ${r.automated.length === 1 ? "issue" : "issues"} to fix` : "No issues found"} in {Object.keys(r.snapshot.values).length} values.
      </p>
      {!!r.automated.length && (
        <ul className="list-disc space-y-1 pl-5">
          {r.automated.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      )}
      {!!r.pending.length && (
        <details>
          <summary>{r.pending.length} extracted values included in the single review</summary>
          <p className="muted">{r.pending.map(k=>fields.find(f=>f.fieldKey===k)?.fieldLabel??k).join(", ")}</p>
        </details>
      )}
      <details>
        <summary>Review all values and reused company details</summary>
        <dl className="snapshot">
          {Object.entries(r.snapshot.values).map(([k, v]) => <div key={k}>
            <dt>{fields.find(f=>f.fieldKey===k)?.fieldLabel??k}</dt>
            <dd>{v}{r.snapshot.reused[k] && <small>From the verified company profile</small>}</dd>
          </div>)}
        </dl>
      </details>
      {fields.some(f=>f.validationStatus==="uncertain") && <div>
        <strong>Check these suggestions against the original before submitting</strong>
        {fields.filter(f=>f.validationStatus==="uncertain").map(f=><p key={f.id} className="muted">{f.fieldLabel}: {f.extractedValue} ({f.sourceDocumentName}, page {f.pageNumber})</p>)}
      </div>}
    </section>
  );
}
