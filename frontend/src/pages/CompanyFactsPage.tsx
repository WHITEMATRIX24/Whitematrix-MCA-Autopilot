import { History, ShieldCheck } from "lucide-react";
import type { DataMode, VerifiedCompanyFact } from "../types/workspace.js";
import { StatusBadge } from "../components/ui/StatusBadge.js";

interface CompanyFactsPageProps {
  facts: VerifiedCompanyFact[];
  dataMode: DataMode;
  liveError?: string | null;
}

export function CompanyFactsPage({ facts, dataMode, liveError }: CompanyFactsPageProps) {
  if (dataMode === "live" && liveError) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-200">
        <div className="font-semibold">Verified Company Facts Unavailable</div>
        <p className="mt-1 text-xs text-rose-300">{liveError}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-white tracking-tight">
            Verified Company Facts
          </h1>
          <p className="mt-0.5 text-sm text-slate-400">
            Authoritative, CA-approved facts reused across MCA filings and Chrome Extension autofill.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500/30 bg-teal-500/10 px-3 py-1.5 text-xs font-medium text-teal-300">
          <ShieldCheck className="h-4 w-4" />
          Only Approved Facts Eligible for Autofill
        </span>
      </div>

      {facts.length === 0 ? (
        <div className="glass-panel rounded-xl p-8 text-center text-sm text-slate-400">
          No verified company facts saved for this company yet. Approve fields in Extraction & Review first.
        </div>
      ) : (
        <div className="glass-panel rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/[0.08] bg-white/[0.02] text-xs font-medium text-slate-400">
                <tr>
                  <th className="px-4 py-3">Field Name</th>
                  <th className="px-4 py-3">Approved Value</th>
                  <th className="px-4 py-3">Source Document</th>
                  <th className="px-4 py-3">Reviewer</th>
                  <th className="px-4 py-3">Verified At</th>
                  <th className="px-4 py-3">Version History</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {facts.map((fact) => (
                  <tr key={fact.id} className="align-top transition-colors hover:bg-white/[0.03]">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-100">{fact.fieldLabel}</div>
                      <div className="font-mono-data text-[11px] text-slate-400">
                        {fact.factKey}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono-data font-semibold text-teal-300">
                      {fact.approvedValue}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-300">
                      {fact.sourceDocumentName}
                      {fact.sourcePage ? ` (p. ${fact.sourcePage})` : ""}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-300">{fact.reviewedBy}</td>
                    <td className="px-4 py-3 font-mono-data text-xs text-slate-400">
                      {new Date(fact.verifiedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <div className="space-y-1">
                        {fact.history.map((h) => (
                          <div
                            key={h.version}
                            className="flex items-center gap-2 text-[11px] text-slate-300"
                          >
                            <History className="h-3 w-3 text-slate-400" />
                            <span className="font-mono-data font-semibold">v{h.version}</span>
                            <span className="font-mono-data truncate max-w-[160px]">
                              {h.approvedValue}
                            </span>
                            {h.isCurrent && <StatusBadge status="verified" label="Current" />}
                          </div>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
