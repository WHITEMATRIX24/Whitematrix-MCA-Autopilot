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
  type EmployeeApprovalStatus,
} from "../api/client.js";
import { FilingFlow } from "../components/ui/FilingFlow.js";
import { StatusBadge } from "../components/ui/StatusBadge.js";
import type { CompanyRecord, DocumentRecord } from "../types/workspace.js";

interface EmployeeReviewPageProps {
  /** One half of the page. Leave out to show both. */
  view?: "validation" | "submit";
  onChangeView?: (view: "validation" | "submit") => void;
  token: string | null;
  company: CompanyRecord | null;
  financialYear: string;
  documents: DocumentRecord[];
  onRefresh?: () => void;
}

type FilterKey =
  | "all"
  | "extracted"
  | "conflicts"
  | "missing"
  | "ai"
  | "calculated"
  | "master"
  | "issues";

type Tone = "ok" | "warn" | "info";

function originBadge(field: AocMappingField): { label: string; tone?: Tone } {
  if (field.hasConflict) return { label: "Conflict", tone: "warn" };
  if (field.candidates.some((c) => c.origin === "ai_suggestion")) return { label: "AI suggested", tone: "warn" };
  if (field.status === "company_master" || field.candidates.some((c) => c.origin === "master")) return { label: "Company profile", tone: "info" };
  if (field.status === "calculated") return { label: "Calculated", tone: "info" };
  if (field.status === "approved" || field.candidates.some((c) => c.origin === "manual")) return { label: "Entered by hand", tone: "ok" };
  if (field.selectedValue !== null) return { label: "Extracted", tone: "ok" };
  return { label: "Not found" };
}

export function EmployeeReviewPage({
  view,
  onChangeView,
  token,
  company,
  financialYear,
  documents,
  onRefresh,
}: EmployeeReviewPageProps) {
  const [mapping, setMapping] = useState<AocMappingSnapshot | null>(null);
  const [validation, setValidation] = useState<AocValidationReport | null>(null);
  const [approvalStatus, setApprovalStatus] = useState<EmployeeApprovalStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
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

  const issueFieldSet = useMemo(() => {
    const s = new Set<number>();
    for (const issue of validation?.issues ?? []) {
      if (issue.inventoryId) s.add(issue.inventoryId);
    }
    return s;
  }, [validation]);

  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, AocMappingField[]>();
    for (const f of mapping?.fields ?? []) {
      if (q && !f.definition.label.toLowerCase().includes(q) && !String(f.definition.id).includes(q) && !f.definition.section.toLowerCase().includes(q)) {
        continue;
      }
      if (filter === "extracted" && f.selectedValue === null) continue;
      if (filter === "conflicts" && !f.hasConflict) continue;
      if (filter === "missing" && f.status !== "missing_information") continue;
      if (filter === "ai" && !f.candidates.some((c) => c.origin === "ai_suggestion")) continue;
      if (filter === "calculated" && f.status !== "calculated") continue;
      if (filter === "master" && f.status !== "company_master") continue;
      if (filter === "issues" && !issueFieldSet.has(f.definition.id)) continue;

      const list = map.get(f.definition.section) ?? [];
      list.push(f);
      map.set(f.definition.section, list);
    }
    return [...map.entries()];
  }, [mapping, query, filter, issueFieldSet]);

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
      setNotice(`Saved correction for #${field.definition.id} (${field.definition.label}). Original evidence preserved.`);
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

  const title = view === "submit" ? "Submit for CA approval" : "Mapping and validation";
  if (!company || !financialYear) {
    return <div className="desk">
      <div className="heading"><h1>{title}</h1></div>
      <p className="ledger muted p-8 text-center">Select a company and financial year first to review all 564 AOC-4 fields.</p>
    </div>;
  }

  const forwarded = approvalStatus?.status === "awaiting_ca_approval";
  const approved = approvalStatus?.status === "ready_for_filing";
  const warningCount = validation?.severityCounts.warning ?? 0;
  const blocking = validation ? ([
    [validation.severityCounts.blocking_error, "blocking error"],
    [validation.severityCounts.missing_mandatory, "missing mandatory field"],
    [validation.severityCounts.conflict, "conflict"],
    [validation.severityCounts.conditional_required, "conditional requirement"],
  ] as Array<[number | undefined, string]>).filter(([n]) => n).map(([n, what]) => `${n} ${what}${n === 1 ? "" : "s"}`) : [];

  return (
    <div className="desk space-y-4">
      <div className="heading">
        <div>
          <h1>{title}</h1>
          <p className="muted">
            {company.name}, CIN {company.cin}, FY {financialYear}, {documents.length} document{documents.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {forwarded && <span className="tag" data-tone="ok"><CheckCircle2 size={14} /> With the CA (revision {approvalStatus?.latestEmployeeApproval?.revision})</span>}
          <button type="button" className="quiet" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
          {onChangeView && (
            <button type="button" className={view === "submit" ? "quiet" : "action"} onClick={() => onChangeView(view === "submit" ? "validation" : "submit")}>
              {view === "submit" ? "Edit fields" : "Continue to submit"}
            </button>
          )}
        </div>
      </div>

      {view === "submit" && approvalStatus && <section className="ledger p-5"><FilingFlow status={approvalStatus.status} /></section>}
      {approvalStatus?.status === "returned_for_correction" && approvalStatus.latestReturn && (
        <div role="alert" className="note" data-tone="warn">
          <Undo2 size={18} />
          <p><strong>Returned by the CA.</strong> {approvalStatus.latestReturn.snapshot?.remarks} Correct this, then submit the filing again.</p>
        </div>
      )}
      {error && <div role="alert" className="note" data-tone="bad"><AlertTriangle size={18} /><p>{error}</p></div>}
      {notice && <div role="status" className="note" data-tone="ok"><CheckCircle2 size={18} /><p>{notice}</p></div>}
      {loading && !mapping && <p role="status" className="muted">Loading fields and checks…</p>}

      {view !== "submit" && mapping && validation && (
        <dl className="tiles">
          {[
            ["Total fields", mapping.totalFields],
            ["Extracted", mapping.statusCounts.extracted ?? 0],
            ["Conflicts", mapping.conflictCount],
            ["Missing", mapping.statusCounts.missing_information ?? 0],
            ["Blocking errors", validation.severityCounts.blocking_error ?? 0],
            ["Checks passed", validation.checksSummary.passedRuleIds.length],
            ["Checks not run", validation.checksSummary.notExecutedRules.length],
          ].map(([label, val]) => <div key={label} className="tile"><dt>{label}</dt><dd><strong>{val}</strong></dd></div>)}
        </dl>
      )}

      {view !== "submit" && documents.length > 0 && (
        <details className="ledger">
          <summary className="section-summary">Uploaded supporting documents <span>{documents.length}</span></summary>
          <ul className="rows border-t border-(--edge)">
            {documents.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-5.5 py-3">
                <span className="break-all">{d.filename}</span>
                <span className="flex items-center gap-3 text-(--soft)">
                  {d.pageCount} {d.pageCount === 1 ? "page" : "pages"} <StatusBadge status={d.processingStatus} />
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {validation && (
        <section className="ledger">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5.5 pt-5 pb-4">
            <h2 className="flex items-center gap-2">
              {validation.approvalBlocked
                ? <ShieldAlert size={19} className="text-(--bad)" />
                : <CheckCircle2 size={19} className="text-(--ok)" />}
              Validation report ({validation.ruleVersion})
            </h2>
            <span className="muted">{validation.aiNotice}</span>
          </div>

          <ul className="rows border-y border-(--edge)">
            {!validation.issues.length && <li className="px-5.5 py-4">No validation issues found.</li>}
            {validation.issues.map((issue, idx) => (
              <li key={`${issue.ruleId}-${idx}`} className="space-y-1 px-5.5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="mr-auto font-semibold">{issue.reason}</strong>
                  {issue.ruleStatus === "pending_ca_confirmation" && <span className="tag">Pending CA confirmation</span>}
                  <StatusBadge status={issue.severity} />
                </div>
                <p>{issue.correctiveAction}</p>
                <p className="muted">
                  {issue.affectedFieldKey}. Rule {issue.ruleId}: {issue.expectedRelationship}
                  {issue.difference ? `. Difference: ${issue.difference}` : ""}
                </p>
              </li>
            ))}
          </ul>

          <div className="grid gap-5 px-5.5 py-5 sm:grid-cols-2">
            <div>
              <h3 className="font-semibold">Checks passed ({validation.checksSummary.passedRuleIds.length})</h3>
              <p className="muted">{validation.checksSummary.passedRuleIds.join(", ") || "None yet."}</p>
            </div>
            <div>
              <h3 className="font-semibold">Not run, missing inputs ({validation.checksSummary.notExecutedRules.length})</h3>
              {validation.checksSummary.notExecutedRules.length ? <ul className="muted list-disc space-y-1 pl-4">
                {validation.checksSummary.notExecutedRules.slice(0, 6).map((r) => <li key={r.ruleId}>{r.ruleId}: {r.reason}</li>)}
              </ul> : <p className="muted">Every check had what it needed.</p>}
            </div>
          </div>
        </section>
      )}

      {view !== "submit" && mapping && <>
        <section className="ledger space-y-4 p-5" aria-label="Filters">
          <div className="search">
            <Search size={16} />
            <input aria-label="Search 564 AOC-4 fields" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by label, number or section" />
          </div>
          <div className="chips" role="group" aria-label="Show">
            {(
              [
                ["all", "All (564)"],
                ["extracted", "Extracted"],
                ["conflicts", "Conflicts"],
                ["missing", "Missing"],
                ["ai", "AI suggestions"],
                ["calculated", "Calculated"],
                ["master", "Company profile"],
                ["issues", "Validation issues"],
              ] as Array<[FilterKey, string]>
            ).map(([k, label]) => (
              <button key={k} type="button" className="chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
            ))}
          </div>
        </section>

        {!sections.length && <p className="ledger muted p-8 text-center">No field matches this search and filter.</p>}
        <div className="ledger rows">
          {sections.map(([sectionName, sectionFields]) => {
            const isOpen = openSections[sectionName] ?? Boolean(query.trim() || filter !== "all");
            return (
              <div key={sectionName}>
                <button type="button" className="section-toggle" aria-expanded={isOpen}
                  onClick={() => setOpenSections((prev) => ({ ...prev, [sectionName]: !isOpen }))}>
                  {sectionName} <span>{sectionFields.length} {sectionFields.length === 1 ? "field" : "fields"}</span>
                </button>
                {isOpen && (
                  <div className="rows border-t border-(--edge)">
                    {sectionFields.map((field) => {
                      const badge = originBadge(field);
                      const idStr = String(field.definition.id);
                      const draft = drafts[idStr] ?? field.selectedValue ?? "";
                      return (
                        <div key={field.definition.id} className="grid items-start gap-x-6 gap-y-3 px-5.5 py-4 md:grid-cols-2">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium">{field.definition.label}</span>
                              <span className="tag" data-tone={badge.tone}>{badge.label}</span>
                            </div>
                            <p className="muted">Field {field.definition.id}</p>
                            {field.candidates.slice(0, 3).map((c, idx) => (
                              <p key={c.id ?? idx} className="muted break-words">
                                Original <strong className="text-(--ink)">{c.value ?? "blank"}</strong>, {c.sourceLocation} ({c.method}
                                {c.confidence != null ? `, ${Math.round(c.confidence * 100)}% sure` : ""})
                              </p>
                            ))}
                            {field.warnings.length > 0 && (
                              <p className="flex items-start gap-1.5 text-(--warn)">
                                <AlertTriangle size={15} className="mt-0.5 shrink-0" /> {field.warnings.join(". ")}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              className="flex-1"
                              aria-label={`Correction for ${field.definition.label}`}
                              value={draft}
                              onChange={(e) => setDrafts((prev) => ({ ...prev, [idStr]: e.target.value }))}
                              placeholder="Enter a value"
                            />
                            <button type="button" className="quiet small" disabled={savingKey === idStr} onClick={() => void handleSaveCorrection(field)}>
                              {savingKey === idStr ? "Saving…" : "Save correction"}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </>}

      {view !== "validation" && <section className="ledger space-y-4 p-6">
        <div>
          <h2>Send the complete filing</h2>
          <p className="muted">
            You don't need to approve fields one by one. Fix every blocking error, missing mandatory field and conflict,
            and answer the conditional questions, before you submit.
          </p>
        </div>
        <label className="field">Notes for the CA (optional)
          <textarea value={approvalNotes} onChange={(e) => setApprovalNotes(e.target.value)} rows={3} />
        </label>
        <label className="check">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          I have reviewed the complete 564-field AOC-4, its source evidence and the validation report.
        </label>
        {warningCount > 0 && (
          <label className="check">
            <input type="checkbox" checked={warningsAck} onChange={(e) => setWarningsAck(e.target.checked)} />
            I have seen the {warningCount} validation warning{warningCount === 1 ? "" : "s"} or uncertain values.
          </label>
        )}
        {validation?.approvalBlocked && (
          <div className="note" data-tone="bad"><ShieldAlert size={18} /><p>Fix {blocking.join(", ") || "the reported issues"} before you submit.</p></div>
        )}
        {approvalStatus?.hasApprover === false && (
          <div className="note" data-tone="warn"><AlertTriangle size={18} />
            <p><strong>No CA can open this company yet.</strong> Ask an administrator to share it with a CA under Company profile, Company access. You can't approve your own filing.</p></div>
        )}
        <button
          type="button"
          className="action"
          disabled={
            !confirmed ||
            (warningCount > 0 && !warningsAck) ||
            approving ||
            Boolean(validation?.approvalBlocked) ||
            forwarded ||
            approved
          }
          onClick={() => void handleApproveAll()}
        >
          {approving
            ? "Submitting…"
            : approved
              ? "Approved by the CA"
              : forwarded
                ? "Submitted to the CA"
                : "Submit for CA approval"}
        </button>
      </section>}
    </div>
  );
}
