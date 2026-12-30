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

const STATUS_TONES: Partial<Record<AocCoverageStatus, string>> = {
  ca_verified: "ok", not_applicable: "ok", extracted_unverified: "info",
  conflicting_values: "warn", missing_information: "bad",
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

  const about = report ? `${report.company.name}, CIN ${report.company.cin}, FY ${financialYear}` : `FY ${financialYear}`;
  const missing = !token || !companyId ? "Select a company to see its coverage."
    : !financialYear ? "Select a financial year, such as 2025-26, to see its coverage." : null;

  return (
    <div className="desk space-y-4">
      <div className="heading">
        <div>
          <h1>AOC-4 · 564-Field Coverage</h1>
          {!missing && <p className="muted">{about}</p>}
        </div>
        {!missing && <button className="quiet" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} /> Refresh
        </button>}
      </div>

      {missing && <p className="ledger muted p-8 text-center">{missing}</p>}
      {error && <p role="alert" className="note" data-tone="bad">{error}</p>}
      {!missing && loading && !report && <p role="status" className="muted">Loading coverage…</p>}

      {!missing && report && (
        <>
          <div className="tiles four">
            {(Object.keys(STATUS_LABELS) as AocCoverageStatus[]).map((status) => (
              <button key={status} type="button" className="tile" aria-pressed={statusFilter === status}
                onClick={() => setStatusFilter((prev) => (prev === status ? "all" : status))}>
                {STATUS_LABELS[status]}<strong>{report.statusCounts[status]}</strong>
              </button>
            ))}
          </div>

          <section className="ledger space-y-4 p-5" aria-label="Filters">
            <div className="flex flex-wrap items-center gap-3">
              <div className="search min-w-[220px] flex-1">
                <Search size={16} />
                <input type="text" aria-label="Search fields" value={query} onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by number, label, source or value" />
              </div>
              <select aria-label="Filter by section" value={sectionFilter} onChange={(e) => setSectionFilter(e.target.value)}>
                <option value="all">All {report.sections.length} sections</option>
                {report.sections.map((s) => (
                  <option key={s.section} value={s.section}>
                    {s.section} ({s.verified}/{s.total} verified)
                  </option>
                ))}
              </select>
              <select aria-label="Filter by status" value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "all" | AocCoverageStatus)}>
                <option value="all">All statuses</option>
                {(Object.keys(STATUS_LABELS) as AocCoverageStatus[]).map((s) => (
                  <option key={s} value={s}>{STATUS_LABELS[s]}</option>
                ))}
              </select>
            </div>
            <div className="chips" role="group" aria-label="How the value is filled in">
              {(Object.keys(METHOD_LABELS) as AocPopulationMethod[]).map((method) => (
                <button key={method} type="button" className="chip" aria-pressed={methodFilter === method}
                  onClick={() => setMethodFilter((prev) => (prev === method ? "all" : method))}>
                  {METHOD_LABELS[method]} ({report.methodCounts[method]})
                </button>
              ))}
            </div>
            <p role="status" className="muted">Showing {filteredFields.length} of {report.totalFields} fields</p>
          </section>

          {!grouped.length && <p className="ledger muted p-8 text-center">No field matches these filters.</p>}
          {grouped.map(([section, rows]) => (
            <details key={section} open className="ledger">
              <summary className="section-summary">
                {section} <span>{rows.length} {rows.length === 1 ? "field" : "fields"}</span>
              </summary>
              <div className="table-scroll border-t border-(--edge)">
                <table className="table min-w-[900px] table-fixed">
                  <colgroup>{[6, 19, 13, 17, 17, 15, 13].map((w, i) => <col key={i} style={{ width: `${w}%` }} />)}</colgroup>
                  <thead>
                    <tr>{["#", "Field", "Method", "Expected source", "Value", "Found in", "Status"].map((h) => <th key={h} scope="col">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.id}>
                        <td className="text-(--soft)">{row.id}</td>
                        <td className="font-medium">{row.field}</td>
                        <td>{METHOD_LABELS[row.populationMethod]}</td>
                        <td>{row.expectedSource}</td>
                        <td className="font-medium">
                          {row.verifiedValue ?? row.extractedValue ?? "—"}
                          {row.distinctValues.length > 1 && <span className="tag mt-1" data-tone="warn">{row.distinctValues.length} different values</span>}
                        </td>
                        <td>
                          {row.sourceReferences.length === 0 ? "—" : row.sourceReferences.slice(0, 2).map((ref, i) => (
                            <div key={i}>{ref.filename ?? "Source"}{ref.location ? `, ${ref.location}` : ref.page ? `, page ${ref.page}` : ""}</div>
                          ))}
                        </td>
                        <td><span className="tag" data-tone={STATUS_TONES[row.status]}>{STATUS_LABELS[row.status]}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ))}
        </>
      )}
    </div>
  );
}
