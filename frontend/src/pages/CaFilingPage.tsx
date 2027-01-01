import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, CircleCheck, CircleSlash, Undo2 } from "lucide-react";
import {
  approveCaFiling, fetchCaReview, fetchCompanyDocuments, fetchDocumentPages, returnCaFiling,
  type CaQueueItem, type CaReviewDetail,
} from "../api/client.js";
import { FilingFlow } from "../components/ui/FilingFlow.js";
import type { DocumentRecord } from "../types/workspace.js";
import { day } from "./CaApprovalsPage.js";
import { OriginalPdf } from "./OriginalPdf.js";

const EVENTS: Record<string, string> = {
  employee_approval: "Submitted by the employee",
  ca_final_approval: "Approved by the CA",
  ca_returned: "Returned for correction",
};

interface CaFilingPageProps {
  item: CaQueueItem;
  token: string;
  onChanged: () => Promise<void>;
  onBack: () => void;
  onHistory: () => void;
}

export function CaFilingPage({ item, token, onChanged, onBack, onHistory }: CaFilingPageProps) {
  const [detail, setDetail] = useState<CaReviewDetail | null>(null);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [showBlank, setShowBlank] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sourceError, setSourceError] = useState("");
  const { companyId, financialYear } = item;

  const load = useCallback(async () => {
    try { setDetail(await fetchCaReview(token, { companyId, financialYear })); }
    catch (err) {
      setError(err instanceof Error ? err.message : "Could not load this filing.");
    }
  }, [token, companyId, financialYear]);
  useEffect(() => {
    void load();
    fetchCompanyDocuments(token, companyId, financialYear).then(setDocuments)
      .catch(() => setSourceError("The source documents could not be loaded. Reopen this filing to try again."));
  }, [load, token, companyId, financialYear]);

  async function decide(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      setConfirmed(false);
      setRemarks("");
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The decision was not saved.");
    }
    await load();
    setBusy(false);
  }

  const submitted = detail?.employeeApproval?.snapshot;
  const all = submitted?.fields ?? [];
  const filled = all.filter((f) => f.selectedValue);
  const selected = all.find((f) => f.id === selectedId) ?? filled.find((f) => f.candidates.length) ?? filled[0];
  const source = selected?.candidates[0];
  const doc = documents.find((d) => d.id === source?.sourceDocumentId);
  const textOnly = doc && !(doc.fileType === "pdf" && doc.objectUrl) ? doc : undefined;
  const [text, setText] = useState<{ id: string; pages: DocumentRecord["pages"] }>();
  useEffect(() => {
    if (!textOnly) return;
    const controller = new AbortController();
    fetchDocumentPages(token, textOnly, controller.signal).then((pages) => setText({ id: textOnly.id, pages }))
      .catch(() => { if (!controller.signal.aborted) setSourceError("The text of this document could not be loaded. Reopen this filing to try again."); });
    return () => controller.abort();
  }, [token, textOnly]);

  const back = <button className="quiet mb-4" onClick={onBack}><ArrowLeft size={16}/> Back to approvals</button>;
  if (!detail) return <div className="desk">{back}{error ? <p role="alert">{error}</p> : <p role="status" className="muted">Loading filing…</p>}</div>;

  const search = query.trim().toLowerCase();
  const visible = (showBlank ? all : filled).filter((f) => !search || `${f.id} ${f.label} ${f.selectedValue ?? ""}`.toLowerCase().includes(search));
  const sections = [...new Set(visible.map((f) => f.section))];
  const pageNumber = source?.sourcePage ?? 1;
  const pages = text && text.id === doc?.id ? text.pages : doc?.pages;
  const page = pages?.find((p) => p.pageNumber === pageNumber) ?? pages?.[0];
  const found = source?.value ? [source.value, Number(source.value).toLocaleString("en-IN")] : [];

  const waiting = detail.status === "awaiting_ca_approval";
  const problems = [...new Set([
    ...(detail.blockers ?? []),
    ...(submitted?.validationIssues ?? []).filter((i) => !["warning", "info"].includes(i.severity)).map((i) => i.reason),
  ])];
  const warnings = (submitted?.validationIssues ?? []).filter((i) => i.severity === "warning");

  return <div className="desk">
    {back}
    <div className="heading"><div>
      <h1>{submitted?.companyName ?? item.companyName}</h1>
      <p className="muted">AOC-4 for FY {financialYear}, CIN {item.companyCin}. Submitted {day(submitted?.approvedAt ?? null)} by {submitted?.actorEmail ?? "an employee"}.</p>
      {submitted?.notes && <p className="mt-2">Employee note: {submitted.notes}</p>}
    </div></div>

    <section className="ledger p-5 mb-4"><FilingFlow status={detail.status}/></section>
    {error && <p role="alert" className="note mb-4" data-tone="bad">{error}</p>}
    {detail.status === "ready_for_filing" && <div role="status" className="note mb-4" data-tone="ok">
      <CircleCheck size={19}/><p><strong>Filing approved.</strong> The approved snapshot is saved.</p>
      <button className="quiet small" onClick={onHistory}>Open history</button>
    </div>}
    {detail.status === "returned_for_correction" && <div role="status" className="note mb-4" data-tone="warn">
      <Undo2 size={19}/><p><strong>Returned to the employee.</strong> {detail.latestReturn?.snapshot.remarks}</p>
    </div>}

    <div className="ca-panes">
      <section className="ledger" aria-label="Submitted values">
        <div className="pane-head">
          <h2>Submitted values</h2>
          <input type="search" aria-label="Find a submitted value" placeholder="Find a field or amount" value={query} onChange={(e) => setQuery(e.target.value)}/>
          <label className="muted check"><input type="checkbox" checked={showBlank} onChange={(e) => setShowBlank(e.target.checked)}/>
            Show the {all.length - filled.length} blank fields</label>
        </div>
        <div className="pane-body">
          {!visible.length && <p className="muted p-5">No submitted value matches.</p>}
          {sections.map((section) => <div key={section}>
            <h3 className="pane-section">{section}</h3>
            {visible.filter((f) => f.section === section).map((f) => <button key={f.id} className="value-row" aria-pressed={f === selected} onClick={() => setSelectedId(f.id)}>
              <span>{f.label}{f.status === "approved" && <small>Entered by the employee</small>}</span>
              <strong>{f.selectedValue ?? "Blank"}</strong>
            </button>)}
          </div>)}
        </div>
      </section>
      <section className="ledger" aria-label="Source document">
        <div className="pane-head">
          <h2>Source document</h2>
          <p className="muted">{doc ? `${doc.filename}, page ${pageNumber}` : source?.sourceLocation ?? "No source"}</p>
        </div>
        <div className="pane-body source" key={`${doc?.id}-${pageNumber}`}>
          {sourceError ? <p role="alert" className="p-5">{sourceError}</p>
            : !doc ? <p className="muted p-5">{selected ? "This value has no source document. The employee entered it by hand, or the file was removed." : "Select a value to see where it came from."}</p>
            : !textOnly && doc.objectUrl ? <OriginalPdf url={doc.objectUrl} token={token} page={pageNumber} zoom={100}/>
            : !page ? <p role="status" className="muted p-5">{text?.id === doc.id ? "No text was read from this document." : "Opening the document…"}</p>
            : <div className="sheet">{page.lines.map((text, i) => <p key={i} className={found.some((v) => text.endsWith(v)) ? "found" : ""}>{text}</p>)}</div>}
        </div>
        {source && source.value !== selected?.selectedValue && <p className="p-4">The document says {source.value}. The employee submitted {selected?.selectedValue ?? "a blank"}.</p>}
      </section>
    </div>

    <div className="grid gap-4 md:grid-cols-2 mb-4">
      <section className="ledger p-5">
        <h2 className="flex items-center gap-2 mb-2">{problems.length ? <CircleSlash size={18} className="text-(--bad)"/> : <CircleCheck size={18} className="text-(--ok)"/>} Checks</h2>
        {problems.length ? <><p>{waiting ? "Approval is blocked until these are fixed:" : "Problems found:"}</p><ul className="list-disc pl-5 mt-2">{problems.map((p) => <li key={p}>{p}</li>)}</ul></>
          : <p>The submitted filing passed its checks.</p>}
        {warnings.length > 0 && <ul className="muted list-disc pl-5 mt-2">{warnings.map((w, i) => <li key={i}>{w.reason}</li>)}</ul>}
      </section>
      <section className="ledger p-5">
        <h2 className="mb-2">Revisions</h2>
        <ol>{(detail.history ?? []).map((h) => <li key={h.id} className="py-1">{EVENTS[h.trigger] ?? "Checks run"} <span className="muted">on {day(h.createdAt)}, revision {h.revision}</span></li>)}</ol>
        <p className="muted">Values entered or corrected by the employee: {submitted?.corrections?.length ?? 0}</p>
        {submitted?.datasetHash && <p className="muted break-all">Fingerprint {submitted.datasetHash}</p>}
      </section>
    </div>

    {waiting && <section className="ledger p-5 grid gap-6 md:grid-cols-2" aria-label="Decision">
      <div>
        <h2>Approve</h2>
        <label className="check my-3"><input type="checkbox" name="confirm" checked={confirmed} disabled={problems.length > 0} onChange={(e) => setConfirmed(e.target.checked)}/>
          I have reviewed the complete filing against its source documents.</label>
        <button className="action" disabled={!confirmed || busy || problems.length > 0} onClick={() => void decide(() => approveCaFiling(token, item, detail.latestRevision))}>Approve filing</button>
      </div>
      <div>
        <h2>Return for correction</h2>
        <label className="field my-3">What should the employee correct?
          <textarea rows={3} value={remarks} onChange={(e) => setRemarks(e.target.value)}/></label>
        <button className="quiet" disabled={busy || remarks.trim().length < 5} onClick={() => void decide(() => returnCaFiling(token, item, remarks.trim()))}><Undo2 size={16}/> Return filing</button>
      </div>
    </section>}
  </div>;
}
