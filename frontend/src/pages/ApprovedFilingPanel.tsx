import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { fetchApprovedFiling, type ApprovedFiling } from "../api/client.js";

function approvedValues({ snapshot }: ApprovedFiling) {
  return (snapshot.fields ?? []).flatMap(({ id, section, label, selectedValue, status }) =>
    selectedValue?.trim() && !["not_applicable_confirmed", "not_applicable", "conflicting_information"].includes(status)
      ? [{ id, section, label, value: selectedValue }]
      : [],
  );
}

export function ApprovedFilingPanel({ token, companyId, financialYear }: {
  token: string;
  companyId: string;
  financialYear: string;
}) {
  const [filing, setFiling] = useState<ApprovedFiling | null>(null);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let active = true;
    fetchApprovedFiling(token, { companyId, financialYear }).then(
      (current) => { if (active) setFiling(current); },
      () => { if (active) setError("The approved data is unavailable. Refresh checks to see the latest filing status."); },
    );
    return () => { active = false; };
  }, [token, companyId, financialYear]);

  async function download() {
    if (!filing) return;
    setDownloading(true);
    setError("");
    try {
      const current = await fetchApprovedFiling(token, { companyId, financialYear });
      if (current.filingId !== filing.filingId || current.revision !== filing.revision ||
          current.snapshot.datasetHash !== filing.snapshot.datasetHash) {
        throw new Error("The approval changed.");
      }
      const { companyCin, formVersion, datasetHash, approvedAt } = current.snapshot;
      const payload = {
        schemaVersion: 1, formType: "AOC-4", formVersion, companyId, companyCin, financialYear,
        filingId: current.filingId, approvalRevision: current.revision, datasetHash, approvedAt,
        fields: approvedValues(current),
      };
      const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `AOC-4-${companyCin ?? "approved"}-${financialYear}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setFiling(null);
      setError("Could not confirm that this approval is current. Refresh checks before downloading.");
    } finally {
      setDownloading(false);
    }
  }

  const values = filing ? approvedValues(filing) : [];

  return <section className="ledger space-y-4 p-5" aria-labelledby="approved-filing-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 id="approved-filing-title">CA-approved filing</h2>
        {filing && <p className="muted">{values.length} approved values · Revision {filing.revision}</p>}
      </div>
      {filing && <button type="button" className="action" disabled={downloading || !values.length} onClick={() => void download()}>
        <Download size={16} /> {downloading ? "Checking approval…" : "Download approved data"}
      </button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {!filing && !error && <p role="status">Loading the approved values…</p>}
    {filing && <details>
      <summary className="cursor-pointer font-semibold">View approved values</summary>
      <dl className="mt-3 grid gap-3 sm:grid-cols-2">
        {values.map(({ id, section, label, value }) => <div key={id} className="rounded-xl border border-(--edge) p-3">
          <dt><small className="muted">{section}</small><div>{label}</div></dt>
          <dd className="break-words font-semibold">{value}</dd>
        </div>)}
      </dl>
    </details>}
  </section>;
}
