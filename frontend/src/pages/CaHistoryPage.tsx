import { useState } from "react";
import { fetchCaReview, type CaQueueItem, type CaSnapshot } from "../api/client.js";
import { day } from "./CaApprovalsPage.js";

function SavedSnapshot({ item, revision, token }: { item: CaQueueItem; revision: number; token: string }) {
  const [snapshot, setSnapshot] = useState<CaSnapshot | null>(null);
  const [message, setMessage] = useState("");
  async function open() {
    if (snapshot) return;
    setMessage("Loading snapshot…");
    try {
      const detail = await fetchCaReview(token, item);
      const saved = [...(detail.approvals ?? []), detail.caApproval].find((a) => a?.revision === revision)?.snapshot;
      setSnapshot(saved ?? null);
      setMessage(saved ? "" : "This snapshot is not available.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not load the snapshot.");
    }
  }
  return <details className="px-6 pb-5" onToggle={(e) => { if (e.currentTarget.open) void open(); }}>
    <summary>View approved snapshot</summary>
    {message && <p role="status" className="muted">{message}</p>}
    <dl className="snapshot">
      {snapshot?.fields?.filter((f) => f.selectedValue).map((f) => <div key={f.id}><dt>{f.label}</dt><dd>{f.selectedValue}</dd></div>)}
    </dl>
  </details>;
}

export function CaHistoryPage({ queue, token }: { queue: CaQueueItem[]; token: string }) {
  const approvals = queue
    .flatMap((item) => (item.approvals ?? (item.caApprovedAt
      ? [{ revision: item.datasetRevision, approvedAt: item.caApprovedAt, approvedBy: "", invalidatedAt: null }] : []))
      .map((approval) => ({ item, approval })))
    .sort((a, b) => b.approval.approvedAt.localeCompare(a.approval.approvedAt));
  return <div className="desk">
    <div className="heading"><div>
      <h1>Approval history</h1>
      <p className="muted">Each approval keeps the exact values that were signed, even if the filing changes later.</p>
    </div></div>
    <div className="ledger">
      {!approvals.length && <p className="muted p-6">Filings you approve will appear here.</p>}
      {approvals.map(({ item, approval }) => <article key={`${item.filingId}-${approval.revision}`} className="history-row">
        <div className="flex flex-wrap items-start gap-3 px-6 pt-5 pb-3">
          <div className="flex-1 min-w-52">
            <h2>{item.companyName}</h2>
            <p className="muted">AOC-4 for FY {item.financialYear}, revision {approval.revision}</p>
          </div>
          <div>
            <p>Approved {day(approval.approvedAt)}{approval.approvedBy && ` by ${approval.approvedBy}`}</p>
            <span className="tag mt-1" data-tone={approval.invalidatedAt ? "warn" : "ok"}>{approval.invalidatedAt ? `No longer valid, edited on ${day(approval.invalidatedAt)}` : "Current approval"}</span>
          </div>
        </div>
        <SavedSnapshot item={item} revision={approval.revision} token={token}/>
      </article>)}
    </div>
  </div>;
}
