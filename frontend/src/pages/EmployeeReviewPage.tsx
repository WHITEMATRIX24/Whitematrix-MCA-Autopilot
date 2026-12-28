import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  RefreshCw,
  Search,
  ShieldAlert,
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
import type { CompanyRecord, DocumentRecord } from "../types/workspace.js";

interface EmployeeReviewPageProps {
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

function originBadge(field: AocMappingField): { label: string; className: string } {
  if (field.hasConflict) return { label: "Conflict", className: "bg-red-500/15 text-red-700 dark:text-red-300" };
  if (field.candidates.some((c) => c.origin === "ai_suggestion")) {
    return { label: "AI Suggested", className: "bg-amber-500/15 text-amber-700 dark:text-amber-300" };
  }
  if (field.status === "company_master" || field.candidates.some((c) => c.origin === "master")) {
    return { label: "Company Master", className: "bg-sky-500/15 text-sky-700 dark:text-sky-300" };
  }
  if (field.status === "calculated") {
    return { label: "Calculated", className: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300" };
  }
  if (field.candidates.some((c) => c.origin === "manual" || c.reviewStatus === "edited")) {
    return { label: "Manual Entry", className: "bg-purple-500/15 text-purple-700 dark:text-purple-300" };
  }
  if (field.selectedValue !== null) {
    return { label: "Extracted", className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" };
  }
  return { label: "Unresolved", className: "bg-slate-500/15 text-slate-600 dark:text-slate-300" };
}

function severityBadgeClass(sev: string): string {
  switch (sev) {
    case "blocking_error":
    case "conflict":
      return "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30";
    case "missing_mandatory":
    case "conditional_required":
      return "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30";
    case "warning":
      return "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30";
    default:
      return "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30";
  }
}

export function EmployeeReviewPage({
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
    const key = field.candidates[0]?.fieldKey || `inventory${field.definition.id}`;
    const value = drafts[String(field.definition.id)] ?? "";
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
      setNotice(`Forwarded to CA queue (revision #${res.approval.revision}).`);
      setConfirmed(false);
      await loadAll();
      onRefresh?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Employee approval blocked.");
    } finally {
      setApproving(false);
    }
  }

  if (!company || !financialYear) {
    return (
      <section className="ledger p-6">
        <h2 className="text-lg font-semibold">Employee Review &amp; Batch Approval</h2>
        <p className="muted mt-2">Select a company and financial year first to review all 564 AOC-4 fields.</p>
      </section>
    );
  }

  const forwarded = approvalStatus?.status === "awaiting_ca_approval";

  return (
    <div className="space-y-5">
      {/* Header */}
      <section className="ledger p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Employee Review &amp; Batch Approval</h1>
          <p className="muted text-sm mt-1">
            {company.name} · CIN <code>{company.cin}</code> · FY <strong>{financialYear}</strong> ·{" "}
            {documents.length} document{documents.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {forwarded && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/15 px-3 py-1 text-xs font-medium text-teal-700 dark:text-teal-300">
              <CheckCircle2 size={14} /> Forwarded to CA (Rev #{approvalStatus?.latestEmployeeApproval?.revision})
            </span>
          )}
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </section>

      {approvalStatus?.status === "returned_for_correction" && approvalStatus.latestReturn && (
        <div role="alert" className="rounded-xl border border-orange-500/40 bg-orange-500/10 p-4 text-sm text-orange-800 dark:text-orange-200 space-y-1">
          <strong>Returned by CA for Correction:</strong>
          <p>{approvalStatus.latestReturn.snapshot?.remarks}</p>
          <p className="text-xs opacity-80">
            Correct the requested items and submit a fresh employee approval before returning to the CA.
          </p>
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-3 text-sm text-teal-700 dark:text-teal-300">
          {notice}
        </div>
      )}

      {/* Compact Summary Bar */}
      {mapping && validation && (
        <section className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {[
            ["Total Fields", mapping.totalFields],
            ["Extracted", mapping.statusCounts.extracted ?? 0],
            ["Conflicts", mapping.conflictCount],
            ["Missing", mapping.statusCounts.missing_information ?? 0],
            ["Blocking Errors", validation.severityCounts.blocking_error ?? 0],
            ["Passed Checks", validation.checksSummary.passedRuleIds.length],
            ["Not Executed", validation.checksSummary.notExecutedRules.length],
          ].map(([label, val]) => (
            <div key={String(label)} className="ledger p-3">
              <div className="muted text-xs">{label}</div>
              <div className="text-lg font-semibold mt-0.5">{val}</div>
            </div>
          ))}
        </section>
      )}

      {/* Uploaded Documents Strip */}
      {documents.length > 0 && (
        <details className="ledger p-4">
          <summary className="cursor-pointer text-sm font-medium inline-flex items-center gap-2">
            <FileText size={15} /> Uploaded supporting documents ({documents.length})
          </summary>
          <ul className="mt-3 space-y-1 text-xs">
            {documents.map((d) => (
              <li key={d.id} className="flex flex-wrap justify-between gap-2 border-b pb-1">
                <span>{d.filename}</span>
                <span className="muted">
                  {d.detectedFormat ?? d.fileType} · {d.pageCount}p · scan: {d.scanStatus} · {d.processingStatus}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* Phase 6 Validation Panel */}
      {validation && (
        <section className="ledger p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold inline-flex items-center gap-2">
              {validation.approvalBlocked ? (
                <ShieldAlert size={18} className="text-red-500" />
              ) : (
                <CheckCircle2 size={18} className="text-teal-500" />
              )}
              Validation Report ({validation.ruleVersion})
            </h2>
            <span className="muted text-xs">{validation.aiNotice}</span>
          </div>

          {validation.issues.length === 0 ? (
            <p className="text-sm text-teal-700 dark:text-teal-300">No validation issues detected.</p>
          ) : (
            <ul className="space-y-2">
              {validation.issues.map((issue, idx) => (
                <li
                  key={`${issue.ruleId}-${idx}`}
                  className={`rounded-lg border p-3 text-xs ${severityBadgeClass(issue.severity)}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-medium">
                    <span>
                      {issue.ruleId} · {issue.affectedFieldKey}
                    </span>
                    <span className="flex gap-2">
                      <span>{issue.severity.replaceAll("_", " ")}</span>
                      {issue.ruleStatus === "pending_ca_confirmation" && (
                        <span className="underline">pending CA confirmation</span>
                      )}
                    </span>
                  </div>
                  <p className="mt-1">{issue.reason}</p>
                  <p className="mt-0.5 opacity-80">
                    Rule: {issue.expectedRelationship}
                    {issue.difference ? ` · Diff: ${issue.difference}` : ""}
                  </p>
                  <p className="mt-0.5 opacity-90">Action: {issue.correctiveAction}</p>
                </li>
              ))}
            </ul>
          )}

          <div className="grid sm:grid-cols-2 gap-3 pt-2 text-xs">
            <div className="rounded-lg border p-3">
              <strong>Checks Passed ({validation.checksSummary.passedRuleIds.length})</strong>
              <p className="muted mt-1">
                {validation.checksSummary.passedRuleIds.length
                  ? validation.checksSummary.passedRuleIds.join(", ")
                  : "None executed yet."}
              </p>
            </div>
            <div className="rounded-lg border p-3">
              <strong>Not Executed — Missing Inputs ({validation.checksSummary.notExecutedRules.length})</strong>
              <ul className="muted mt-1 list-disc pl-4 space-y-0.5">
                {validation.checksSummary.notExecutedRules.slice(0, 6).map((r) => (
                  <li key={r.ruleId}>
                    <code>{r.ruleId}</code>: {r.reason}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* Search & Filters */}
      <section className="ledger p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-2.5 opacity-50" />
          <input
            aria-label="Search 564 AOC-4 fields"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by field label, ID, or section..."
            className="w-full rounded-lg border bg-transparent py-1.5 pl-8 pr-3 text-sm"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["all", "All (564)"],
              ["extracted", "Extracted"],
              ["conflicts", "Conflicts"],
              ["missing", "Missing"],
              ["ai", "AI Suggestions"],
              ["calculated", "Calculated"],
              ["master", "Company Master"],
              ["issues", "Validation Issues"],
            ] as Array<[FilterKey, string]>
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`rounded-full px-3 py-1 text-xs border ${filter === k ? "bg-teal-600 text-white border-teal-600" : ""}`}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* 14-Section Collapsible Inventory */}
      <section className="space-y-3">
        {sections.map(([sectionName, sectionFields]) => {
          const isOpen = openSections[sectionName] ?? Boolean(query.trim() || filter !== "all");
          return (
            <div key={sectionName} className="ledger overflow-hidden">
              <button
                type="button"
                className="w-full flex items-center justify-between px-4 py-3 text-left text-sm font-medium"
                onClick={() => setOpenSections((prev) => ({ ...prev, [sectionName]: !isOpen }))}
              >
                <span className="inline-flex items-center gap-2">
                  {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  {sectionName}
                </span>
                <span className="muted text-xs">{sectionFields.length} fields</span>
              </button>
              {isOpen && (
                <div className="border-t divide-y">
                  {sectionFields.map((field) => {
                    const badge = originBadge(field);
                    const idStr = String(field.definition.id);
                    const draft = drafts[idStr] ?? field.selectedValue ?? "";
                    return (
                      <div key={field.definition.id} className="p-3 text-xs space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="muted mr-2">#{field.definition.id}</span>
                            <span className="font-medium text-sm">{field.definition.label}</span>
                          </div>
                          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${badge.className}`}>
                            {badge.label}
                          </span>
                        </div>
                        {field.candidates.length > 0 && (
                          <div className="muted space-y-0.5 pl-2 border-l">
                            {field.candidates.slice(0, 3).map((c, idx) => (
                              <div key={c.id ?? idx}>
                                Original: <strong>{c.value ?? "∅"}</strong> · {c.sourceLocation} ({c.method}
                                {c.confidence != null ? `, conf ${Math.round(c.confidence * 100)}%` : ""})
                              </div>
                            ))}
                          </div>
                        )}
                        {field.warnings.length > 0 && (
                          <div className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                            <AlertTriangle size={12} /> {field.warnings.join(" · ")}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            aria-label={`Correction for ${field.definition.label}`}
                            value={draft}
                            onChange={(e) => setDrafts((prev) => ({ ...prev, [idStr]: e.target.value }))}
                            placeholder="Enter or correct value..."
                            className="flex-1 min-w-[180px] rounded border bg-transparent px-2.5 py-1 text-xs"
                          />
                          <button
                            type="button"
                            disabled={savingKey === idStr}
                            onClick={() => void handleSaveCorrection(field)}
                            className="rounded border px-2.5 py-1 text-xs font-medium"
                          >
                            {savingKey === idStr ? "Saving..." : "Save Correction"}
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
      </section>

      {/* Single Primary Batch Approval Bar */}
      <section className="ledger p-5 space-y-3 border-t-2 border-teal-500/40">
        <h2 className="text-base font-semibold">Batch Approval &amp; Forward to CA</h2>
        <p className="muted text-xs">
          Individual field approval is not required. Resolve all blocking errors, mandatory fields, conflicts, and
          required conditional answers before forwarding this complete dataset revision to the CA for final approval.
        </p>
        <textarea
          value={approvalNotes}
          onChange={(e) => setApprovalNotes(e.target.value)}
          placeholder="Optional employee review notes for the CA..."
          rows={2}
          className="w-full rounded-lg border bg-transparent p-2.5 text-xs"
        />
        <label className="flex items-center gap-2 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          I confirm I have reviewed the complete 564-field AOC-4 dataset, source evidence, and validation report.
        </label>
        {(validation?.severityCounts.warning ?? 0) > 0 && (
          <label className="flex items-center gap-2 text-xs cursor-pointer text-amber-700 dark:text-amber-300">
            <input
              type="checkbox"
              checked={warningsAck}
              onChange={(e) => setWarningsAck(e.target.checked)}
            />
            I acknowledge the {validation?.severityCounts.warning} validation warning(s) / uncertain value(s).
          </label>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={
              !confirmed ||
              ((validation?.severityCounts.warning ?? 0) > 0 && !warningsAck) ||
              approving ||
              Boolean(validation?.approvalBlocked) ||
              forwarded
            }
            onClick={() => void handleApproveAll()}
            className="rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
          >
            {approving
              ? "Forwarding..."
              : forwarded
                ? "Forwarded to CA Queue"
                : "Approve All & Forward to CA"}
          </button>
          {validation?.approvalBlocked && (
            <span className="text-xs text-red-600 dark:text-red-400">
              Blocked: resolve {validation.severityCounts.blocking_error ?? 0} blocking error(s),{" "}
              {validation.severityCounts.missing_mandatory ?? 0} missing mandatory field(s),{" "}
              {validation.severityCounts.conflict ?? 0} conflict(s), and{" "}
              {validation.severityCounts.conditional_required ?? 0} conditional requirement(s).
            </span>
          )}
        </div>
      </section>
    </div>
  );
}
