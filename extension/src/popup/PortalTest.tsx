// Built only by `npm run build:portal-test`. Fills random values, with no approval, to see how MCA's form reacts.
import { useState } from "react";
import type { Aoc4Report } from "../content/aoc4.js";
import { Aoc4Results, aoc4Tab } from "./App.js";
import { CONTENT_VERSION } from "./connection.js";

export function PortalTest() {
  const [report, setReport] = useState<Aoc4Report | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function fill() {
    setBusy(true); setError(""); setReport(null);
    try {
      const { fill } = await aoc4Tab();
      // The content script chooses the values, because only it can see which boxes are open.
      setReport(await fill({ companyName: "", companyCin: "", financialYear: "", formType: "AOC-4", formVersion: "v3-2025.07", fields: [] }));
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to fill this page."); }
    finally { setBusy(false); }
  }
  return <main className="shell">
    <header className="header"><div className="brand"><div><h1>MCA portal test</h1><span className="brand-label">Version {CONTENT_VERSION}, not for real filings</span></div></div></header>
    <section className="content stack">
      <div className="notice warning">Fills random values. Do not press Save or Submit on the form. Close the tab when you finish.</div>
      <button className="primary" disabled={busy} onClick={() => void fill()}>{busy ? "Filling…" : "Fill random values"}</button>
      {error && <div className="notice error" role="alert">{error}</div>}
      {report && !report.filled.length && !report.attention.length && <div className="notice warning">No open, empty boxes were found on this part.</div>}
      {report && <Aoc4Results report={report}/>}
    </section>
  </main>;
}
