import { useEffect, useState } from "react";
import { API_BASE } from "../api/client.js";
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
    fetch(url, {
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
  if (!r) return <p>{message || "Loading validation…"}</p>;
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
      const response = await fetch(url, {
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
    <section id="package-review" className="master ledger mb-4 p-5">
      <h2 className="font-semibold">
        AOC-4 preparation · FY {r.snapshot.year} · Revision {r.revision}
      </h2>
      <p role="status">
        {approved
          ? "CA approved"
          : ready
            ? "Ready for CA approval"
            : "In review"}{" "}
        · {r.automated.length} automated issues · {Object.keys(r.snapshot.values).length} values in this revision
      </p>
      {!approved && !!report.approvals.length && (
        <p>Earlier approval invalidated. A new approval is required.</p>
      )}
      {!!r.automated.length && (
        <ul className="my-3 list-disc pl-5">
          {r.automated.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      )}
      {!!r.pending.length && (
        <details>
          <summary>{r.pending.length} extracted values included in the single review</summary>
          {r.pending.map(k=>fields.find(f=>f.fieldKey===k)?.fieldLabel??k).join(", ")}
        </details>
      )}
      <details className="my-2">
        <summary>Review all values and reused company details</summary>
        {Object.entries(r.snapshot.values).map(([k, v]) => (
          <p key={k}>
            {fields.find(f=>f.fieldKey===k)?.fieldLabel??k} · {v}
            {r.snapshot.reused[k] ? " · Verified company profile" : ""}
          </p>
        ))}
      </details>
      {!approved && fields.some(f=>f.validationStatus==="uncertain") && <div className="my-3">
        <strong>Check these suggestions against the original before approving</strong>
        {fields.filter(f=>f.validationStatus==="uncertain").map(f=><p key={f.id}>{f.fieldLabel} · {f.extractedValue} · {f.sourceDocumentName} p. {f.pageNumber}</p>)}
      </div>}
      {partner && !approved && (
        <button disabled={!ready || busy} onClick={() => approve(r.revision)}>
          Approve entire AOC-4
        </button>
      )}
      {report.approvals.map((a) => (
        <p key={a.revision}>
          <a
            className="underline"
            download={"AOC-4-" + a.snapshot.year + "-r" + a.revision + ".json"}
            href={
              "data:application/json;charset=utf-8," +
              encodeURIComponent(JSON.stringify(a, null, 2))
            }
          >
            Download {r.revision === a.revision ? "approved" : "historical"}{" "}
            snapshot · r{a.revision} · {new Date(a.createdAt).toLocaleString()}
          </a>
        </p>
      ))}
      <p role="alert">{message}</p>
    </section>
  );
}
