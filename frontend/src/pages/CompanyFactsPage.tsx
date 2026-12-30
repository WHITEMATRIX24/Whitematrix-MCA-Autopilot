import type { VerifiedCompanyFact } from "../types/workspace.js";

interface CompanyFactsPageProps {
  facts: VerifiedCompanyFact[];
  liveError?: string | null;
}

export function CompanyFactsPage({ facts, liveError }: CompanyFactsPageProps) {
  return <div className="desk">
    <div className="heading"><div>
      <h1>Saved company details</h1>
      <p className="muted">Approved details that can be reused in later filings and in the Chrome extension.</p>
    </div></div>
    {/* The workspace already shows the error itself above this page. */}
    {liveError ? <p className="ledger muted p-8 text-center">Saved company details could not be loaded.</p>
      : !facts.length ? <p className="ledger muted p-8 text-center">Nothing saved for this company yet. Approve a value under Check details, then save it for future filings.</p>
      : <div className="ledger table-scroll">
        <table className="table">
          <thead><tr>{["Detail", "Approved value", "Source document", "Reviewed by", "Verified on", "Versions"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{facts.map((fact) => <tr key={fact.id}>
            <td className="font-medium">{fact.fieldLabel}</td>
            <td className="font-semibold">{fact.approvedValue}</td>
            <td>{fact.sourceDocumentName}{fact.sourcePage ? `, page ${fact.sourcePage}` : ""}</td>
            <td>{fact.reviewedBy}</td>
            <td>{new Date(fact.verifiedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</td>
            <td>{fact.history.map((h) => <div key={h.version} className="flex flex-wrap items-center gap-2 pb-1">
              v{h.version} {h.approvedValue} {h.isCurrent && <span className="tag" data-tone="ok">Current</span>}
            </div>)}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </div>;
}
