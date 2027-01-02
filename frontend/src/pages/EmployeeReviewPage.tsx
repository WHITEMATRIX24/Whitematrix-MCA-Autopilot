import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Search,
  ShieldAlert,
  Undo2,
} from "lucide-react";
import {
  fetchAocMapping,
  fetchAocValidation,
  fetchEmployeeApprovalStatus,
  saveEmployeeFieldCorrection,
  submitEmployeeApproveAll,
  type AocMappingField,
  type AocMappingSnapshot,
  type AocValidationReport,
  type AocValidationIssue,
  type EmployeeApprovalStatus,
} from "../api/client.js";
import { FilingFlow } from "../components/ui/FilingFlow.js";
import { ApprovedFilingPanel } from "./ApprovedFilingPanel.js";
import { OriginalPdf } from "./OriginalPdf.js";
import type { CompanyRecord, DocumentRecord } from "../types/workspace.js";

interface EmployeeReviewPageProps {
  onOpenDocuments?: () => void;
  token: string | null;
  company: CompanyRecord | null;
  financialYear: string;
  documents: DocumentRecord[];
  onRefresh?: () => void;
}

const BLOCKING = new Set(["blocking_error", "missing_mandatory", "conflict", "conditional_required"]);

const YES_NO = new Set([11, 12, 31, 34, 38, 42, 60, 61, 62, 75, 189, 317, 397, 398, 399, 401, 426, 474, 514, 515]);
const CHOICES: Record<number, string[]> = {
  10: ["Adopted", "Provisional unadopted", "Revised"],
  46: ["Individual", "Auditor's firm"],
  59: ["Commercial & Industrial", "Banking Company", "Insurance Company", "Power Company", "Non-banking Financial Company"],
  400: ["Section 135", "Unspent CSR amount", "None"],
};

const FIELD_LABELS: Record<number,string> = {
  47: "Auditor membership or firm registration number",
  61: "Consolidated financial statements required?",
  92: "Net carrying value",
  193: "Gross fixed-asset cost",
  194: "Accumulated depreciation",
  393: "Highest-turnover product or service code",
  407: "Filing signatory DIN",
};

function sectionLabel(section: string) {
  return section.replace(/^\d+\s*[·.-]\s*/, "");
}

export function EmployeeReviewPage({
  onOpenDocuments,
  token,
  company,
  financialYear,
  documents,
  onRefresh,
}: EmployeeReviewPageProps) {
  const [revisionTarget, setRevisionTarget] = useState<string | null>(null);
  const [mapping, setMapping] = useState<AocMappingSnapshot | null>(null);
  const [validation, setValidation] = useState<AocValidationReport | null>(null);
  const [approvalStatus, setApprovalStatus] = useState<EmployeeApprovalStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [fieldView, setFieldView] = useState<"prepared" | "all">("prepared");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [preview, setPreview] = useState<{ document: DocumentRecord; page: number } | null>(null);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [warningsAck, setWarningsAck] = useState(false);
  const [approvalNotes, setApprovalNotes] = useState("");
  const [approving, setApproving] = useState(false);

  const loadAll = useCallback(async () => {
    if (!token || !company || !financialYear) return;
    setLoading(true);
    setError(null);
    try {
      const [m, v, s] = await Promise.all([
        fetchAocMapping(token, company.id, financialYear),
        fetchAocValidation(token, company.id, financialYear),
        fetchEmployeeApprovalStatus(token, company.id, financialYear),
      ]);
      setMapping(m);
      setValidation(v);
      setApprovalStatus(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load employee review workspace.");
    } finally {
      setLoading(false);
    }
  }, [token, company, financialYear]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!token || !company || !financialYear) return;
    if (approvalStatus?.status !== "awaiting_ca_approval" && approvalStatus?.status !== "ready_for_filing") return;
    const { id } = company;
    const { status, latestRevision } = approvalStatus;
    let active = true;
    const refreshStatus = async () => {
      const current = await fetchEmployeeApprovalStatus(token, id, financialYear).catch(() => null);
      if (active && current && (current.status !== status || current.latestRevision !== latestRevision)) {
        void loadAll();
      }
    };
    const timer = window.setInterval(() => void refreshStatus(), 10_000);
    window.addEventListener("focus", refreshStatus);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshStatus);
    };
  }, [token, company, financialYear, approvalStatus, loadAll]);

  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, AocMappingField[]>();
    for (const f of mapping?.fields ?? []) {
      if (fieldView === "prepared" && !f.selectedValue?.trim() && !f.hasConflict) continue;
      const label = FIELD_LABELS[f.definition.id] ?? f.definition.label;
      if (q && ![label, f.definition.label, f.definition.section, String(f.definition.id)]
        .some((value) => value.toLowerCase().includes(q))) continue;
      const list = map.get(f.definition.section) ?? [];
      list.push(f);
      map.set(f.definition.section, list);
    }
    return [...map.entries()];
  }, [mapping, query, fieldView]);

  async function handleSaveCorrection(field: AocMappingField) {
    if (!token || !company) return;
    const extractedKey = field.candidates[0]?.fieldKey;
    // Some extraction keys cover several fields; address this one by its inventory number.
    const shared = mapping?.fields.some(
      (f) => f !== field && f.candidates.some((c) => c.fieldKey === extractedKey),
    );
    const key = extractedKey && !shared ? extractedKey : `inventory${field.definition.id}`;
    const value = drafts[String(field.definition.id)] ?? field.selectedValue ?? "";
    setSavingKey(String(field.definition.id));
    setError(null);
    setNotice(null);
    try {
      await saveEmployeeFieldCorrection(token, company.id, key, {
        financialYear,
        value,
        fieldLabel: field.definition.label,
        section: field.definition.section,
      });
      setNotice(`Saved ${FIELD_LABELS[field.definition.id] ?? field.definition.label}.`);
      setConfirmed(false);
      setWarningsAck(false);
      setDrafts((old) => {
        const next = {...old};
        delete next[String(field.definition.id)];
        return next;
      });
      await loadAll();
      onRefresh?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save correction.");
    } finally {
      setSavingKey(null);
    }
  }

  async function handleApproveAll() {
    if (!token || !company || !confirmed || validation?.approvalBlocked) return;
    setApproving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await submitEmployeeApproveAll(token, company.id, {
        financialYear,
        datasetConfirmed: true,
        warningsAcknowledged: warningsAck,
        expectedRevision: approvalStatus?.latestRevision,
        notes: approvalNotes.trim() || undefined,
      });
      setNotice(`Submitted to the CA as revision ${res.approval.revision}.`);
      setConfirmed(false);
      await loadAll();
      onRefresh?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit this filing.");
    } finally {
      setApproving(false);
    }
  }

  if (!company || !financialYear) return <div className="desk">
    <div className="heading"><h1>Review filing</h1></div>
    <p className="ledger muted p-8">Select a company and financial year to review its filing.</p>
  </div>;

  const issues = validation?.issues ?? [];
  const blocking = [...new Map(issues.filter((item) => BLOCKING.has(item.severity))
    .map((item) => [JSON.stringify([item.ruleId, item.affectedFieldKey, item.reason]), item])).values()];
  const warnings = issues.filter((item) => item.severity === "warning");
  const conditionalQuestions = issues.filter((item) =>
    item.severity === "info" && item.ruleId.startsWith("STAT-COND-") && item.inventoryId);
  const information = issues.filter((item) => item.severity === "info" && !conditionalQuestions.includes(item));
  const forwarded = approvalStatus?.status === "awaiting_ca_approval";
  const approved = approvalStatus?.status === "ready_for_filing";
  const approvalKey = JSON.stringify([company?.id, financialYear, approvalStatus?.filingId, approvalStatus?.latestRevision]);
  const showWorkingValues = !approved || revisionTarget === approvalKey;
  const draftsPending = (mapping?.fields ?? []).some((field) => {
    const draft = drafts[String(field.definition.id)];
    return draft !== undefined && draft !== (field.selectedValue ?? "");
  });

  function fieldsFor(issue: AocValidationIssue) {
    if (issue.ruleId === "FIN-FA-001") return [193, 194, 92].flatMap((id) =>
      (mapping?.fields ?? []).filter((f) => f.definition.id === id));
    const exact = (mapping?.fields ?? []).find((f) => f.definition.id === issue.inventoryId);
    if (exact) return [exact];
    const matched = (mapping?.fields ?? []).filter((f) => f.candidates.some((c) => c.fieldKey === issue.affectedFieldKey));
    return matched.length === 1 ? matched : [];
  }

  function editor(field: AocMappingField) {
    const { id, dataType } = field.definition;
    const key = String(id);
    const label = FIELD_LABELS[id] ?? field.definition.label;
    const value = drafts[key] ?? field.selectedValue ?? "";
    const change = (next: string) => setDrafts((prev) => ({...prev, [key]: next}));
    const knownOptions = CHOICES[id] ?? (YES_NO.has(id) || dataType === "boolean" ? ["Yes", "No"] : null);
    const evidence = [...new Map(field.candidates
      .filter((item) => item.value?.trim() && item.reviewStatus !== "rejected")
      .map((item) => [JSON.stringify([item.sourceDocumentId, item.sourceLocation, item.value]), item])).values()];
    const alternatives = [...new Set(evidence.map((item) => item.value!))];
    const selectOptions = knownOptions ?? (field.hasConflict && alternatives.length > 1 ? alternatives : null);
    const useText = !knownOptions && selectOptions && value !== "" && !selectOptions.includes(value);
    const requiresFileOrSignature = /\b(?:attachment|digital signature|dsc)\b/i.test(field.definition.label);
    const canEdit = !requiresFileOrSignature;
    return (
      <div key={id} className="rounded-xl border border-(--edge) p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-sm">{label}</strong>
          <span className="tag">{field.hasConflict ? "Review source values" : field.selectedValue !== null
            ? field.status === "approved" ? "Saved" : "Prepared"
            : field.status === "requires_portal_lookup" ? "Check in MCA" : "Blank"}</span>
        </div>
        {canEdit ? <div className="mt-2 flex flex-wrap items-center gap-2">
          {selectOptions && !useText ? (
            <select className="min-w-44 flex-1" aria-label={label} value={value}
              onChange={(e) => change(e.target.value)}>
              <option value="" disabled>Choose an answer</option>
              {value && !selectOptions.includes(value) && <option value={value}>{value}</option>}
              {selectOptions.map((option) => <option key={option}>{option}</option>)}
              {!knownOptions && <option value=" ">Enter another value</option>}
            </select>
          ) : (
            <input className="min-w-44 flex-1" aria-label={label} value={value}
              inputMode={["currency","decimal","integer"].includes(dataType) ? "decimal" : undefined}
              type={dataType === "date" && (!value || /^\d{4}-\d{2}-\d{2}$/.test(value)) ? "date" : "text"}
              onChange={(e) => change(e.target.value)} placeholder="Enter a value" />
          )}
          <button type="button" className="quiet small" disabled={savingKey !== null || loading || !value.trim()}
            onClick={() => void handleSaveCorrection(field)}>
            {savingKey === key ? "Saving…" : "Save correction"}
          </button>
        </div> : <div className="mt-2">
          {field.selectedValue && <p className="muted">{field.selectedValue}</p>}
          {onOpenDocuments && <button className="quiet small" type="button" onClick={onOpenDocuments}>Open documents</button>}
        </div>}
        {evidence.length > 0 && <details className="mt-2 text-sm">
          <summary className="cursor-pointer">Source evidence</summary>
          <ul className="mt-2 space-y-1.5">
            {evidence.slice(0,8).map((item, index) => {
              const doc = documents.find((d) => d.id === item.sourceDocumentId);
              return <li key={item.id ?? index} className="break-words">
                <strong>{item.value}</strong>
                <p className="muted">{doc ? `${doc.filename} · ` : ""}{item.sourceLocation}</p>
                {doc?.fileType === "pdf" && doc.objectUrl && token &&
                  <button className="quiet small" type="button"
                    onClick={() => setPreview({document:doc,page:item.sourcePage ?? 1})}>Open source page</button>}
              </li>;
            })}
          </ul>
        </details>}
      </div>
    );
  }

  const preparedCount = (mapping?.fields ?? []).filter((field) => field.selectedValue?.trim()).length;
  const documentCount = documents.filter((doc) => doc.processingStatus === "awaiting_review" || doc.processingStatus === "verified").length;

  function displaySource(field: AocMappingField) {
    const selected = field.candidates.find((candidate) =>
      candidate.reviewStatus !== "rejected" && candidate.value === field.selectedValue);
    if (!selected) return field.hasConflict ? "Several source values" : field.selectedValue ? "Saved filing value" : "";
    const doc = documents.find((item) => item.id === selected.sourceDocumentId);
    return [doc?.filename, selected.sourceLocation].filter(Boolean).join(" · ");
  }

  const assetEvidence = documents.flatMap((d) => (d.supportingEvidence ?? [])
    .filter((r) => r.key === "assetHistoricalGrossReconstruction")
    .map((r) => ({...r,filename:d.filename})));

  return (
    <div className="desk space-y-4">
      <div className="heading">
        <div><h1>Review filing</h1><p className="muted">{company.name} · FY {financialYear}</p></div>
        <div className="flex flex-wrap gap-2">
          {showWorkingValues && mapping && <a href="#extracted-details" className="quiet">View {preparedCount} prepared values</a>}
          <button type="button" className="quiet" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} /> {showWorkingValues ? "Refresh checks" : "Refresh approval"}
          </button>
        </div>
      </div>
      {approvalStatus && <section className="ledger p-5"><FilingFlow status={approvalStatus.status} /></section>}
      {approved && token && approvalStatus && <ApprovedFilingPanel
        key={`${approvalStatus.latestRevision}:${approvalStatus.filingId}`}
        token={token} companyId={company.id} financialYear={financialYear}
      />}
      {approved && <section className="ledger space-y-3 p-5">
        <h2>Approved by the CA</h2>
        <p className="muted">{showWorkingValues
          ? "These checks apply to the working values. Saving corrections requires fresh CA approval."
          : "Your approved snapshot is ready to use."}</p>
        <button type="button" className="quiet" onClick={() => setRevisionTarget(showWorkingValues ? null : approvalKey)}>
          {showWorkingValues ? "Hide revision checks" : "Prepare a revision"}
        </button>
      </section>}
      {approvalStatus?.status === "returned_for_correction" && <div role="alert" className="note" data-tone="warn">
        <Undo2 size={18} /><p><strong>Returned by the CA.</strong> {approvalStatus.latestReturn?.snapshot?.remarks}</p>
      </div>}
      {error && <div role="alert" className="note" data-tone="bad"><AlertTriangle size={18}/><p>{error}</p></div>}
      {notice && <div role="status" className="note" data-tone="ok"><CheckCircle2 size={18}/><p>{notice}</p></div>}
      {loading && <p className="muted" role="status">Checking this filing…</p>}

      {showWorkingValues && validation && <>
        <section className="ledger space-y-4 p-5" aria-labelledby="review-attention">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="review-attention">Needs attention</h2>
            <span className="tag" data-tone={blocking.length ? "warn" : "ok"}>{blocking.length} blocking</span>
          </div>
          {blocking.length === 0 && <p className="muted">No issues are blocking submission.</p>}
          {blocking.map((issue, index) => {
            const fixedAssets = issue.ruleId === "FIN-FA-001";
            const fields = fieldsFor(issue);
            return <article key={`${issue.ruleId}-${index}`} className="rounded-xl border border-(--edge) p-4 space-y-3">
              <div className="flex gap-2">
                <ShieldAlert size={18} className="mt-0.5 shrink-0 text-(--bad)" />
                <div>
                  <h3 className="font-semibold">{fixedAssets ? "Fixed assets don’t balance" : issue.reason}</h3>
                  <p className="muted">{fixedAssets
                    ? "Check the CA-confirmed figures. Gross cost minus accumulated depreciation should equal net carrying value."
                    : issue.correctiveAction}</p>
                </div>
              </div>
              {fixedAssets && assetEvidence.map((e, n) => <details key={n} className="text-sm">
                <summary>Possible gross cost from the workbook · {e.value}</summary>
                <p className="muted">{e.filename} · {e.source}</p>
              </details>)}
              {fields.length > 0 && <div className={fixedAssets ? "grid gap-2 lg:grid-cols-3" : "space-y-2"}>
                {fields.map(editor)}
              </div>}
              {fields.length === 0 && issue.category === "document" && onOpenDocuments &&
                <button type="button" className="quiet" onClick={onOpenDocuments}>Open documents</button>}
            </article>;
          })}
        </section>
        {warnings.length > 0 && <section className="ledger space-y-2 p-5">
          <h2>Warnings to acknowledge</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm">{warnings.map((item,index) =>
            <li key={`${item.ruleId}-${index}`}>{item.reason}</li>)}</ul>
        </section>}
      </>}

      {conditionalQuestions.length > 0 && <details className="ledger p-5">
        <summary className="cursor-pointer font-semibold">Confirm applicability</summary>
        <div className="mt-3 space-y-2">{conditionalQuestions.flatMap(fieldsFor).map(editor)}</div>
      </details>}

      {showWorkingValues && mapping && <section id="extracted-details" className="ledger space-y-4 p-5 scroll-mt-5" aria-labelledby="review-extracted">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="review-extracted">Extracted details</h2>
            <p className="muted">See what’s filled, where it came from, and edit any value here.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="tag" data-tone="ok">{preparedCount} prepared {preparedCount === 1 ? "value" : "values"}</span>
            <span className="tag">{documentCount} processed {documentCount === 1 ? "document" : "documents"}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="chips" role="group" aria-label="Fields to display">
            <button type="button" className="chip" aria-pressed={fieldView === "prepared"} onClick={() => setFieldView("prepared")}>Prepared fields</button>
            <button type="button" className="chip" aria-pressed={fieldView === "all"} onClick={() => setFieldView("all")}>All fields</button>
          </div>
          <div className="search grow">
            <Search size={16} />
            <input aria-label="Search filing fields" value={query} onChange={(e) => {setQuery(e.target.value);setFieldView("all");}}
              placeholder="Find a field by name or section" />
          </div>
        </div>
        <div className="rows">
          {sections.map(([section, fields], sectionIndex) => {
            const open = openSections[section] ?? (Boolean(query.trim()) || sectionIndex === 0);
            const sectionPrepared = fields.filter((f) => f.selectedValue?.trim()).length;
            return <div key={section}>
              <button type="button" className="section-toggle" aria-expanded={open}
                onClick={() => setOpenSections((old) => ({...old, [section]: !open}))}>
                {sectionLabel(section)} <span>{sectionPrepared} filled</span>
              </button>
              {open && <div className="rows">
                {fields.map((field) => {
                  const {id, label} = field.definition;
                  const source = displaySource(field);
                  const fieldLabel = FIELD_LABELS[id] ?? label;
                  return <div key={id} className="space-y-2 p-3">
                    <div className="grid items-start gap-2 sm:grid-cols-[1fr_1.25fr_auto]">
                      <span className="text-sm font-medium">{fieldLabel}</span>
                      <div className="min-w-0 text-sm">
                        <p className="break-words whitespace-pre-wrap line-clamp-3">
                          {field.selectedValue ?? (field.hasConflict ? "Review source values" :
                            field.status === "requires_portal_lookup" ? "Check in MCA" :
                            field.status === "not_applicable_confirmed" ? "Not applicable" : "Blank")}
                        </p>
                        {source && <p className="muted text-xs break-words">{source}</p>}
                      </div>
                      <button type="button" className="quiet small justify-self-start" aria-label={`Review or edit ${fieldLabel}`}
                        aria-expanded={editingId === id} onClick={() => setEditingId((old) => old === id ? null : id)}>
                        {editingId === id ? "Close" : "Review / edit"}
                      </button>
                    </div>
                    {editingId === id && editor(field)}
                  </div>;
                })}
              </div>}
            </div>;
          })}
          {!sections.length && <p className="muted py-4">{query.trim()
            ? "No fields match your search."
            : "No prepared values yet. Upload documents to start extraction."}</p>}
        </div>
      </section>}

      {showWorkingValues && validation && <details className="ledger p-5 text-sm">
        <summary className="cursor-pointer font-semibold">Validation details</summary>
        <div className="my-3 space-y-2 muted">
          <p>Checks passed ({validation.checksSummary.passedRuleIds.length})</p>
          <p>Not run, missing inputs ({validation.checksSummary.notExecutedRules.length})</p>
          {blocking.map((item,index) => <p key={index}>{item.ruleId} · {item.expectedRelationship}</p>)}
          {information.map((item,index) => <p key={index}>{item.reason}</p>)}
          {validation.checksSummary.notExecutedRules.map((item) => <p key={item.ruleId}>{item.reason}</p>)}
        </div>
      </details>}

      {!approved && <section className="ledger space-y-4 p-5">
        <div><h2>Submit to the CA</h2>
          <p className="muted">{validation?.approvalBlocked
            ? "Resolve the blocking issues above to submit."
            : "Send the reviewed filing as one package."}</p>
        </div>
        <label className="field">Notes for the CA (optional)
          <textarea value={approvalNotes} onChange={(e) => setApprovalNotes(e.target.value)} rows={2} />
        </label>
        <label className="check">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          I’ve reviewed the applicable fields and their sources.
        </label>
        {approvalStatus?.hasApprover === false && (
          <div className="note" data-tone="warn"><ShieldAlert size={18} />
            <p><strong>No CA can open this company yet.</strong> Ask an administrator to share it with a CA under Company profile, Company access. You can't approve your own filing.</p></div>
        )}
        {warnings.length > 0 && <label className="check">
          <input type="checkbox" checked={warningsAck} onChange={(e) => setWarningsAck(e.target.checked)} />
          I’ve reviewed the warnings above.
        </label>}
        {draftsPending && <p className="muted">Save your field changes before submitting.</p>}
        <button type="button" className="action"
          disabled={!validation || !approvalStatus || validation.approvalBlocked || !confirmed ||
            (warnings.length > 0 && !warningsAck) || draftsPending || loading || savingKey !== null ||
            approving || forwarded || approvalStatus.hasApprover === false}
          onClick={() => void handleApproveAll()}>
          {approving ? "Submitting…" : forwarded ? "Submitted to the CA" : "Submit for CA approval"}
        </button>
      </section>}

      {preview?.document.objectUrl && token && (
        <dialog open className="ledger fixed inset-0 z-50 m-auto max-h-[90vh] w-[min(56rem,94vw)] overflow-auto p-4"
          aria-label="Original source" onKeyDown={(event) => { if(event.key==="Escape") setPreview(null); }}>
          <div className="mb-3 flex items-center justify-between gap-4">
            <strong>{preview.document.filename} · Page {preview.page}</strong>
            <button type="button" className="quiet" autoFocus onClick={() => setPreview(null)}>Close source</button>
          </div>
          <OriginalPdf url={preview.document.objectUrl} token={token} page={preview.page} zoom={1} />
        </dialog>
      )}
    </div>
  );
}
