import { useEffect, useState } from "react";
import { API_BASE, request } from "../api/client.js";
import type { ExtractionFieldItem } from "../types/workspace.js";

type Revision = {
  revision: number;
  trigger: string;
  automated: string[];
  pending: string[];
  createdAt: string;
  snapshot: {
    year: string;
    values: Record<string, string>;
    reused: Record<string, string>;
  };
};
type Report = { current: Revision; approvals: Revision[] };
export function Checks({
  token,
  fields,
  partner,
  refresh,
}: {
  token: string;
  fields: ExtractionFieldItem[];
  partner: boolean;
  refresh?: () => Promise<void>;
}) {
  const url = API_BASE + "/filings/" + fields[0].filingId + "/checks";
  const [report, set] = useState<Report>(),
    [busy, lock] = useState(false),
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
        if (!controller.signal.aborted) set(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) notify("Unable to load checks.");
      });
    return () => controller.abort();
  }, [url, fields, token]);
  const r = report?.current;
  if (!r) return <p role="status" className="muted mt-4">{message || "Loading checks…"}</p>;
  const approved = r.trigger === "approval",
    ready = !r.automated.length;
  async function approve(revision: number) {
    if (
      !window.confirm(
        "I have checked the complete AOC-4 against the source documents, including uncertain values and reused company details. Approve revision "+revision+"? This does not submit to MCA.",
      )
    )
      return;
    lock(true);
    try {
      const response = await request(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify({ revision, confirm: true }),
      });
      if (!response.ok) throw Error();
      const next = await response.json();
      set({ current: next, approvals: [next, ...report!.approvals] });
      if(refresh) void refresh().catch(()=>notify("Approved. Reload to see the latest values."));
    } catch {
      notify("Approval blocked. Reload and review the current revision.");
    } finally {
      lock(false);
    }
  }
  return (
    <section id="package-review" className="ledger mt-4 space-y-3 p-6">
      <h2>
        Automatic checks for FY {r.snapshot.year}, revision {r.revision}
      </h2>
      <p role="status">
        {approved
          ? "CA approved"
          : ready
            ? "Ready for CA approval"
            : "In review"}{" "}
with {r.automated.length} automated {r.automated.length === 1 ? "issue" : "issues"} and {Object.keys(r.snapshot.values).length} values in this revision.
      </p>
      {!approved && !!report.approvals.length && (
        <p>Earlier approval invalidated. A new approval is required.</p>
      )}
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
      {!approved && fields.some(f=>f.validationStatus==="uncertain") && <div>
        <strong>Check these suggestions against the original before approving</strong>
        {fields.filter(f=>f.validationStatus==="uncertain").map(f=><p key={f.id} className="muted">{f.fieldLabel}: {f.extractedValue} ({f.sourceDocumentName}, page {f.pageNumber})</p>)}
      </div>}
      {partner && !approved && (
        <button className="action" disabled={!ready || busy} onClick={() => approve(r.revision)}>
          Approve entire AOC-4
        </button>
      )}
      {report.approvals.map((a) => (
        <p key={a.revision}>
          <a
            download={"AOC-4-" + a.snapshot.year + "-r" + a.revision + ".json"}
            href={
              "data:application/json;charset=utf-8," +
              encodeURIComponent(JSON.stringify(a, null, 2))
            }
          >
            Download {r.revision === a.revision ? "approved" : "historical"}{" "}
            snapshot, revision {a.revision}, {new Date(a.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
          </a>
        </p>
      ))}
      {message && <p role="alert" className="note" data-tone="bad">{message}</p>}
    </section>
  );
}
