import { useCallback, useEffect, useState } from "react";
import { isFinancialYear } from "@mca-autopilot/schemas";
import type { Aoc4Item, Aoc4Report, Aoc4Snapshot } from "../content/aoc4.js";
import "./popup.css";
import { connectContentScript } from "./connection.js";

const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:4000/api/v1";
const localWorkspace = /^http:\/\/localhost:4000\/api\/v1\/?$/.test(API_BASE) || /^http:\/\/127\.0\.0\.1:4000\/api\/v1\/?$/.test(API_BASE);

interface CompanyOption { id: string; name: string; cin: string; }
function isMca(url: URL) {
  return url.protocol === "https:" && (url.hostname === "mca.gov.in" || url.hostname.endsWith(".mca.gov.in"));
}
class SessionEnded extends Error {}
async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(API_BASE.replace(/\/$/, "") + path, { ...options, cache: "no-store", signal: AbortSignal.timeout(12000) });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== "/auth/login") throw new SessionEnded("Your session ended. Sign in again.");
  if (!response.ok) throw new Error(data.error || "Request failed (" + response.status + ")");
  return data as T;
}
function Mark({ name }: { name: "brand" | "shield" | "arrow" | "globe" }) {
  const paths = {
    brand: <><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12.5 9 5 9-5"/><path d="m3 17 9 5 9-5"/></>,
    shield: <><path d="M12 22s7-3 7-10V5l-7-3-7 3v7c0 7 7 10 7 10Z"/><path d="m9 12 2 2 4-4"/></>,
    arrow: <><path d="M5 12h14m-6-6 6 6-6 6"/></>,
    globe: <><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18m0-18a15 15 0 0 0 0 18"/></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
function Items({ title, items, open = false }: { title: string; items: Aoc4Item[]; open?: boolean }) {
  if (!items.length) return null;
  return <details open={open}><summary>{title} ({items.length})</summary>{items.map(item => <p key={item.id}>{item.label}{item.reason && ": " + item.reason}</p>)}</details>;
}
export function Aoc4Results({ report }: { report: Aoc4Report }) {
  return <div role="status">
    <div className="report-grid">{([["Filled", report.filled], ["Already right", report.alreadyCorrect], ["Check", report.attention], ["Other parts", report.notOnPage]] as const).map(([label, items]) => <div key={label}><strong>{items.length}</strong><span>{label}</span></div>)}</div>
    <Items title="Check these yourself" open items={report.attention}/>
    <Items title="Enter these by hand" items={report.byHand}/>
    <Items title="On other parts, or not shown" items={report.notOnPage}/>
  </div>;
}
/** The open AOC-4 form. Filling it again re-checks the address, so switching tabs or pages in between is refused. */
export async function aoc4Tab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) throw new Error("No active browser tab.");
  const { id, url: address } = tab;
  const url = new URL(address);
  const live = isMca(url) && url.pathname.endsWith("/form-aoc4.html");
  const test = localWorkspace && ["localhost", "127.0.0.1"].includes(url.hostname) && url.pathname.endsWith("/aoc4-mock.html");
  if (!live && !test) throw new Error("Open AOC-4 on the MCA portal first (the online form, not the OFFLINE page).");
  return { live, async fill(snapshot: Aoc4Snapshot) {
    await connectContentScript(chrome, id, url.pathname);
    const response = await chrome.tabs.sendMessage(id, { type: "FILL_AOC4", url: address, snapshot }, { frameId: 0 }) as { ok: boolean; report?: Aoc4Report; error?: string };
    if (!response?.ok || !response.report) throw new Error(response?.error ?? "The form did not return a report. Refresh it and try again.");
    return response.report;
  } };
}
export function App() {
  const [token, setToken] = useState("");
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [financialYear, setFinancialYear] = useState("");
  const [report, setReport] = useState<Aoc4Report | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"connect" | "fill" | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [page, setPage] = useState<"mca" | "test" | "other">("other");

  const connect = useCallback(async (credentials: { email: string; password: string } | { savedToken: string }) => {
    setError(""); setBusy("connect");
    try {
      const accessToken = "savedToken" in credentials ? credentials.savedToken
        : (await request<{ accessToken: string }>("/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(credentials) })).accessToken;
      const result = await request<{ companies: CompanyOption[] }>("/companies", { headers: { Authorization: "Bearer " + accessToken } });
      await chrome.storage.session.set({ officeAccessToken: accessToken });
      setToken(accessToken); setCompanies(result.companies); setCompanyId(result.companies[0]?.id || "");
    } catch (err) {
      if (err instanceof Error && err.message === "Failed to fetch") setError("Cannot reach your workspace. Check that the server is running, then sign in.");
      // A saved sign-in lasts an hour. When the server refuses it, just ask again.
      else if ("savedToken" in credentials) await chrome.storage.session.remove("officeAccessToken").catch(() => {});
      else setError(err instanceof Error ? err.message : "Could not sign in.");
    } finally { setBusy(null); setPassword(""); }
  }, []);

  useEffect(() => {
    let active = true;
    void chrome.storage.session.get("officeAccessToken").catch(() => ({} as Record<string, unknown>)).then(({ officeAccessToken }) => {
      if (active && typeof officeAccessToken === "string") void connect({ savedToken: officeAccessToken });
    });
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      if (!active || !tab?.url) return;
      const url = new URL(tab.url);
      setPage(isMca(url) ? "mca" : ["localhost", "127.0.0.1"].includes(url.hostname) && url.pathname.endsWith("/aoc4-mock.html") ? "test" : "other");
    }).catch(() => {});
    return () => { active = false; };
  }, [connect]);

  const selected = companies.find(c => c.id === companyId);
  async function fillForm() {
    setBusy("fill"); setError(""); setReport(null);
    try {
      const { live, fill } = await aoc4Tab();
      const { status, snapshot } = await request<{ status: string; snapshot: Aoc4Snapshot }>(
        "/companies/" + encodeURIComponent(companyId) + "/approved-filing-snapshot?financialYear=" + encodeURIComponent(financialYear),
        { headers: { Authorization: "Bearer " + token } });
      if (status !== "ready_for_filing" || snapshot.companyCin !== selected?.cin || snapshot.financialYear !== financialYear)
        throw new Error("The approved filing does not match this company and year.");
      if (live && /placeholder|sample|synthetic/i.test(snapshot.companyName)) throw new Error("Sample data cannot be entered on the MCA portal.");
      setReport(await fill(snapshot));
    } catch (err) {
      if (err instanceof SessionEnded) signOut();
      setError(err instanceof Error ? err.message : "Unable to fill this page.");
    }
    finally { setBusy(null); }
  }
  function signOut() {
    void chrome.storage.session.remove("officeAccessToken");
    setToken(""); setCompanies([]); setCompanyId(""); setReport(null); setError("");
  }

  return <main className="shell">
    <header className="header">
      <div className="brand"><div className="brand-mark"><Mark name="brand"/></div><div><h1>MCA Autopilot</h1><span className="brand-label">WhiteMatrix</span></div></div>
      <span className={"connection " + (token ? "online" : busy === "connect" ? "pending" : "offline")}><i/>{token ? "Connected" : busy === "connect" ? "Connecting" : "Signed out"}</span>
    </header>
    <section className="content">
      <div className="intro"><h2>{token ? "Fill AOC-4" : "Sign in"}</h2><p>{token ? "Uses only the filing with final CA approval." : "Use the same account as on the website."}</p></div>
      {error && <div className="notice error" role="alert">{error}</div>}
      {!token ? <form className="stack" onSubmit={e => { e.preventDefault(); void connect({ email, password }); }}>
        <label>Work email<input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@yourfirm.com"/></label>
        <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)}/></label>
        <button className="primary" disabled={!!busy}>{busy ? "Signing in…" : "Sign in"}<Mark name="arrow"/></button>
      </form> : <div className="stack">
        <label>Company<select value={companyId} disabled={!!busy || !companies.length} onChange={e => { setCompanyId(e.target.value); setReport(null); setError(""); }}>
          {!companies.length && <option value="">No companies yet</option>}{companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>{selected && <span className="cin">{selected.cin}</span>}</label>
        <label>Financial year<input placeholder="2025-26" value={financialYear} disabled={!!busy} onChange={e => { setFinancialYear(e.target.value.trim()); setReport(null); }}/></label>
        <button className="primary" disabled={!!busy || !companyId || !isFinancialYear(financialYear)} onClick={() => void fillForm()}>{busy === "fill" ? "Filling…" : "Fill this part"}<Mark name="arrow"/></button>
        {report && <section className="readiness"><Aoc4Results report={report}/><p>Open the next part of the form and press Fill this part again.</p></section>}
        <div className="page-status"><Mark name="globe"/><span>{page === "mca" ? "MCA portal detected" : page === "test" ? "Local test form detected" : "Open AOC-4 on the MCA portal in this tab"}</span></div>
        <div className="actions"><button className="text-button" onClick={signOut} disabled={!!busy}>Sign out</button></div>
      </div>}
    </section>
    <footer><Mark name="shield"/><span>Check every value before you submit. OTP, CAPTCHA and DSC stay manual.</span></footer>
  </main>;
}
