import { useEffect, useMemo, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import {
  fetchAocCoverage,
  type AocCoverageReport,
  type AocCoverageStatus,
  type AocPopulationMethod,
} from "../api/client.js";

const STATUS_LABELS: Record<AocCoverageStatus, string> = {
  ca_verified: "CA verified",
  not_applicable: "Not applicable (confirmed)",
  extracted_unverified: "Extracted but unverified",
  conflicting_values: "Conflicting values",
  missing_information: "Missing information",
  awaiting_extraction: "Awaiting extraction",
  awaiting_calculation: "Awaiting calculation",
  requires_manual_input: "Requires manual input",
};

const METHOD_LABELS: Record<AocPopulationMethod, string> = {
  document_extraction: "Document extraction",
  company_master: "Company master database",
  rule_based_calculation: "Rule-based calculation",
  conditional_field: "Conditional field",
  mca_portal_lookup: "MCA portal lookup",
  manual_ca_input: "Manual CA input",
  attachment_or_declaration: "Attachment or declaration",
};

interface CoverageDashboardProps {
  token: string | null;
  companyId: string;
  financialYear: string;
}

export function CoverageDashboard({
  token,
  companyId,
  financialYear,
}: CoverageDashboardProps) {
  const [report, setReport] = useState<AocCoverageReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [sectionFilter, setSectionFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | AocCoverageStatus>("all");
  const [methodFilter, setMethodFilter] = useState<"all" | AocPopulationMethod>("all");

  async function load() {
    if (!token || !companyId || !financialYear) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAocCoverage(token, companyId, financialYear);
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load coverage.");
      setReport(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [token, companyId, financialYear]);

  const filteredFields = useMemo(() => {
    if (!report) return [];
    const q = query.trim().toLowerCase();
    return report.fields.filter((row) => {
      if (sectionFilter !== "all" && row.section !== sectionFilter) return false;
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (methodFilter !== "all" && row.populationMethod !== methodFilter) return false;
      if (q) {
        return (
          row.field.toLowerCase().includes(q) ||
          row.expectedSource.toLowerCase().includes(q) ||
          String(row.id) === q ||
          (row.extractedValue ?? "").toLowerCase().includes(q) ||
          (row.verifiedValue ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [report, query, sectionFilter, statusFilter, methodFilter]);

  const grouped = useMemo(() => {
    const map = new Map<string, typeof filteredFields>();
    for (const row of filteredFields) {
      const list = map.get(row.section) ?? [];
      list.push(row);
      map.set(row.section, list);
    }
    return Array.from(map.entries());
  }, [filteredFields]);

  if (!token || !companyId) {
    return (
      <div className="desk">
        <div className="heading"><h1>AOC-4 564-Field Coverage</h1></div>
        <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-600">
          Sign in and select a client company to view live PostgreSQL coverage.
        </div>
      </div>
    );
  }

  if (!financialYear) {
    return (
      <div className="desk">
        <div className="heading"><h1>AOC-4 564-Field Coverage</h1></div>
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          Select a financial year (e.g. 2025-26) in the topbar to scope this 564-field coverage report.
        </div>
      </div>
    );
  }

  return (
    <div className="desk space-y-5">
      <div className="heading">
        <div>
          <p className="today">
            {report ? `${report.company.name} · CIN ${report.company.cin}` : "Live PostgreSQL audit"} · FY {financialYear}
          </p>
          <h1>AOC-4 · 564-Field Coverage</h1>
        </div>
        <button className="action" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {report && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(Object.keys(STATUS_LABELS) as AocCoverageStatus[]).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter((prev) => (prev === status ? "all" : status))}
                className={`rounded-lg border p-3 text-left transition ${
                  statusFilter === status
                    ? "border-teal-600 bg-teal-50"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="text-xs text-slate-600">{STATUS_LABELS[status]}</div>
                <div className="mt-1 font-mono text-xl font-semibold text-slate-900">
                  {report.statusCounts[status]}
                </div>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">Population methods:</span>
            {(Object.keys(METHOD_LABELS) as AocPopulationMethod[]).map((method) => (
              <button
                key={method}
                type="button"
                onClick={() => setMethodFilter((prev) => (prev === method ? "all" : method))}
                className={`rounded-full border px-2.5 py-1 ${
                  methodFilter === method
                    ? "border-teal-600 bg-teal-50 text-teal-800 font-medium"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                }`}
              >
                {METHOD_LABELS[method]} ({report.methodCounts[method]})
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={15} className="pointer-events-none absolute left-2.5 top-2.5 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search field #, label, source, or value..."
                className="w-full rounded border border-slate-200 py-1.5 pl-8 pr-3 text-sm"
              />
            </div>
            <select
              aria-label="Filter by section"
              value={sectionFilter}
              onChange={(e) => setSectionFilter(e.target.value)}
              className="rounded border border-slate-200 px-2.5 py-1.5 text-sm"
            >
              <option value="all">All 14 sections</option>
              {report.sections.map((s) => (
                <option key={s.section} value={s.section}>
                  {s.section} ({s.verified}/{s.total} verified)
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "all" | AocCoverageStatus)}
              className="rounded border border-slate-200 px-2.5 py-1.5 text-sm"
            >
              <option value="all">All statuses</option>
              {(Object.keys(STATUS_LABELS) as AocCoverageStatus[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
            <span className="text-xs text-slate-500 font-mono">
              Showing {filteredFields.length} / {report.totalFields}
            </span>
          </div>

          <div className="space-y-4">
            {grouped.map(([section, rows]) => (
              <details key={section} open className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                <summary className="cursor-pointer bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-900 border-b border-slate-200">
                  {section} <span className="font-normal text-slate-500">({rows.length} fields)</span>
                </summary>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 w-12">#</th>
                        <th className="px-3 py-2">Field</th>
                        <th className="px-3 py-2">Method</th>
                        <th className="px-3 py-2">Expected source</th>
                        <th className="px-3 py-2">Extracted / Verified</th>
                        <th className="px-3 py-2">Source reference</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rows.map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50/70 align-top">
                          <td className="px-3 py-2 font-mono text-slate-500">{row.id}</td>
                          <td className="px-3 py-2 font-medium text-slate-900">{row.field}</td>
                          <td className="px-3 py-2 text-slate-600">{METHOD_LABELS[row.populationMethod]}</td>
                          <td className="px-3 py-2 text-slate-600">{row.expectedSource}</td>
                          <td className="px-3 py-2 font-mono text-slate-900">
                            {row.verifiedValue ?? row.extractedValue ?? "—"}
                            {row.distinctValues.length > 1 && (
                              <div className="text-[11px] text-orange-700 mt-0.5">
                                {row.distinctValues.length} conflicting values
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-slate-600">
                            {row.sourceReferences.length === 0 ? (
                              "—"
                            ) : (
                              row.sourceReferences.slice(0, 2).map((ref, i) => (
                                <div key={i} className="truncate max-w-[220px]">
                                  {ref.filename ?? "Source"}
                                  {ref.location ? ` · ${ref.location}` : ref.page ? ` · p.${ref.page}` : ""}
                                </div>
                              ))
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <span className="inline-block rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                              {STATUS_LABELS[row.status]}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
