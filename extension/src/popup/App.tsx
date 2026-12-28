import { useCallback, useEffect, useState } from "react";
import { attachmentStatus, formCatalog, isFinancialYear, listFormProfiles, type FormMappingDefinition, type ValidationResult } from "@mca-autopilot/schemas";
import type { AutofillReport } from "../content/autofill.js";
import "./popup.css";
import { connectContentScript } from "./connection.js";

const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:4000/api/v1";
const localWorkspace = /^http:\/\/localhost:4000\/api\/v1\/?$/.test(API_BASE) || /^http:\/\/127\.0\.0\.1:4000\/api\/v1\/?$/.test(API_BASE);

interface CompanyOption { id: string; name: string; cin: string; }
interface AutofillResponse {
  isSyntheticPocData: boolean;
  company: CompanyOption;
  filing: { id: string; formType: string; formVersion: string; financialYear: string; status: string };
  reviewedFields?: {key:string; label:string; value:string}[];
  verifiedValues: Record<string, string>;
  validation: ValidationResult;
  formMapping: FormMappingDefinition;
}
function isMca(url: URL) {
  return url.protocol === "https:" && (url.hostname === "mca.gov.in" || url.hostname.endsWith(".mca.gov.in"));
}
async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(API_BASE.replace(/\/$/, "") + path, { ...options, cache: "no-store", signal: AbortSignal.timeout(12000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed (" + response.status + ")");
  return data as T;
}
function Mark({ name }: { name: "brand" | "refresh" | "shield" | "arrow" | "check" | "globe" }) {
  const paths = {
    brand: <><path d="M3 18V6l9 7 9-7v12M7 18v-5m10 5v-5"/></>,
    refresh: <><path d="M20 11a8 8 0 1 0-2 6m2-11v5h-5"/></>,
    shield: <><path d="M12 22s7-3 7-10V5l-7-3-7 3v7c0 7 7 10 7 10Z"/><path d="m9 12 2 2 4-4"/></>,
    arrow: <><path d="M5 12h14m-6-6 6 6-6 6"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    globe: <><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18m0-18a15 15 0 0 0 0 18"/></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
export function App() {
  const [token, setToken] = useState("");
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [form,setForm] = useState("DIR-12");
  const [financialYear,setFinancialYear] = useState("");
  const profile = listFormProfiles().find(profile=>profile.formType===form);
  const catalogEntry = formCatalog.find(entry=>entry.formType===form);
  const yearQuery = profile?.financialYearRequired && financialYear
    ? "?financialYear="+encodeURIComponent(financialYear) : "";
  const [companyId, setCompanyId] = useState("");
  const [data, setData] = useState<AutofillResponse | null>(null);
  const [copyStatus,setCopyStatus] = useState("");
  const [report, setReport] = useState<AutofillReport | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"connect" | "load" | "fill" | null>(localWorkspace ? "connect" : null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [page, setPage] = useState<"mca" | "test" | "other">("other");

  const connect = useCallback(async (credentials?: { email: string; password: string }, savedToken?: string) => {
    setError(""); setBusy("connect"); setToken(""); setData(null); setReport(null);
    try {
      const login = savedToken ? { accessToken: savedToken } : credentials
        ? await request<{ accessToken: string }>("/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(credentials) })
        : localWorkspace
          ? await request<{ accessToken: string }>("/auth/poc-token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role: "ca_associate" }) })
          : null;
      if (!login) throw new Error("Sign in to your office account.");
      const result = await request<{ companies: CompanyOption[] }>("/companies", { headers: { Authorization: "Bearer " + login.accessToken } });
      if (!localWorkspace) await chrome.storage.session.set({ officeAccessToken: login.accessToken });
      setToken(login.accessToken); setCompanies(result.companies);
      setCompanyId(previous => result.companies.some(c => c.id === previous) ? previous : result.companies[0]?.id || "");
    } catch (err) {
      if (!localWorkspace && savedToken) await chrome.storage.session.remove("officeAccessToken").catch(() => {});
      setError(err instanceof Error && err.message !== "Failed to fetch" ? err.message : "Cannot reach your workspace. Check that the server is running and retry.");
    } finally { setBusy(null); setPassword(""); }
  }, []);

  useEffect(() => {
    let active = true;
    if (localWorkspace) void connect();
    else void chrome.storage.session.get("officeAccessToken").then(({ officeAccessToken }) => { if (active && typeof officeAccessToken === "string") void connect(undefined, officeAccessToken); }).catch(() => {});
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      if (!active || !tab?.url) return;
      const url = new URL(tab.url);
      setPage(isMca(url) ? "mca" : (["localhost", "127.0.0.1"].includes(url.hostname) && url.pathname.endsWith("/dir12-mock.html")) ? "test" : "other");
    }).catch(() => {});
    return () => { active = false; };
  }, [connect]);

  async function load() {
    if (!token || !companyId || !profile) return;
    setBusy("load"); setError(""); setData(null); setReport(null);
    try {
      const result = await request<AutofillResponse>("/companies/" + encodeURIComponent(companyId) + "/autofill/" + encodeURIComponent(form) + yearQuery, { headers: { Authorization: "Bearer " + token } });
      if (result.company.id !== companyId || result.company.cin !== companies.find(c=>c.id===companyId)?.cin ||
          result.filing.formType !== form || result.filing.formVersion !== profile.formVersion ||
          (yearQuery && result.filing.financialYear !== financialYear))
        throw new Error("Company, filing version or year mismatch. Reload this filing.");
      setData(result);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not load verified filing."); }
    finally { setBusy(null); }
  }

  async function fill() {
    if (!data || data.company.id !== companyId || !data.validation.isValid) return;
    setBusy("fill"); setError(""); setReport(null);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url) throw new Error("No active browser tab.");
      const url = new URL(tab.url);
      const test = localWorkspace && ["localhost", "127.0.0.1"].includes(url.hostname) && url.pathname.endsWith("/dir12-mock.html");
      const live = isMca(url) && url.pathname.endsWith("/form-dir12.html") && form==="DIR-12";
      if (!test && !live) throw new Error("Open the supported DIR-12 form.");
      const fresh = await request<AutofillResponse>("/companies/" + encodeURIComponent(companyId) + "/autofill/" + encodeURIComponent(form) + yearQuery,
        {headers:{Authorization:"Bearer " + token}});
      if (fresh.company.id !== companyId || fresh.company.cin !== data.company.cin ||
          fresh.filing.financialYear !== data.filing.financialYear || fresh.filing.id !== data.filing.id || fresh.filing.formType !== form ||
          fresh.filing.formVersion !== data.filing.formVersion || !fresh.validation.isValid) {
        setData(null);
        throw new Error("The filing or its approval changed. Reload reviewed values.");
      }
      const demo = live && (fresh.isSyntheticPocData || /placeholder|sample|synthetic/i.test(fresh.company.name));
      
      const [active] = await chrome.tabs.query({active:true,currentWindow:true});
      if (active?.id !== tab.id || active.url !== tab.url) throw new Error("The active form changed.");
      setData(fresh);
      await connectContentScript(chrome, tab.id, url.pathname);
      const response = await chrome.tabs.sendMessage(tab.id, {
        type:demo ? "PREVIEW_MCA_FORM" : "FILL_MCA_FORM", synthetic:fresh.isSyntheticPocData, url:tab.url, cin:fresh.company.cin, formType:fresh.filing.formType,
        formVersion:fresh.filing.formVersion, fields:fresh.formMapping.fields, verifiedValues:fresh.verifiedValues,
      }, {frameId:0}) as { ok:boolean; report?:AutofillReport; error?:string };
      if (!response?.ok || !response.report) throw new Error(response?.error ?? "Content script connected but returned no autofill report.");
      setReport(response.report);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to fill this page."); }
    finally { setBusy(null); }
  }

  const selected = companies.find(c => c.id === companyId);
  return <main className="shell">
    <header className="header">
      <div className="brand"><div className="brand-mark"><Mark name="brand"/></div><div><h1>MCA Autopilot</h1><span className="brand-label">WhiteMatrix</span></div></div>
      <span className={"connection " + (token ? "online" : busy === "connect" ? "pending" : "offline")}><i/>{token ? "Connected" : busy === "connect" ? "Connecting" : "Offline"}</span>
    </header>
    <section className="content">
      <div className="intro"><span className="eyebrow">{localWorkspace ? "LOCAL DEVELOPMENT" : "FILING WORKSPACE"}</span><h2>{token ? "Prepare a filing" : localWorkspace ? "Your filing workspace" : "Sign in"}</h2><p>{token ? "Choose a client and load CA-verified information." : localWorkspace ? "Automatically connecting to your local workspace." : "Use your office account to access verified company information."}</p></div>
      {error && <div className="notice error" role="alert">{error}</div>}
      {!token ? localWorkspace ? <button className="primary" disabled={!!busy} onClick={() => void connect()}>{busy ? "Connecting…" : "Retry connection"}<Mark name="refresh"/></button> :
      <form className="stack" onSubmit={e => { e.preventDefault(); void connect({ email, password }); }}>
        <label>Work email<input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@yourfirm.com"/></label>
        <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)}/></label>
        <button className="primary" disabled={!!busy}>{busy ? "Signing in…" : "Sign in"}<Mark name="arrow"/></button>
      </form> : <div className="stack">
        <label>Client company<select aria-label="Client company" value={companyId} disabled={!!busy || !companies.length} onChange={e => { setCompanyId(e.target.value); setData(null); setReport(null); setError(""); }}>
          {!companies.length && <option value="">No active companies</option>}{companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>{selected && <span className="cin">{selected.cin}</span>}</label>
        <label>Filing form<select value={form} disabled={!!busy} onChange={e=>{setForm(e.target.value);setFinancialYear("");setData(null);setReport(null);setError("")}}>
          <optgroup label="Filing assistance">{listFormProfiles().map(profile=>
            <option key={profile.formType} value={profile.formType}>{profile.formType}</option>)}</optgroup>
          {(["company","llp"] as const).map(entity=><optgroup key={entity} label={entity==="company"?"Company reference":"LLP reference"}>
            {formCatalog.filter(entry=>entry.entity===entity && !listFormProfiles().some(p=>p.formType===entry.formType)).map(entry=>
              <option key={entry.formType} value={entry.formType}>{entry.formType}</option>)}
          </optgroup>)}
        </select></label>
        {profile?.financialYearRequired && <label>Financial year<input placeholder="2025-26" value={financialYear}
          disabled={!!busy} onChange={e=>{setFinancialYear(e.target.value.trim());setData(null)}}/></label>}
        {!profile && catalogEntry && <section className="readiness">
          <p>{catalogEntry.workflow==="xbrl" ? "Prepare and validate the instance document in MCA’s XBRL utility." : "Prepare this filing on MCA using the official instructions."}</p>
          {catalogEntry.guidance && <p>{catalogEntry.guidance}</p>}
          <a href={catalogEntry.source} target="_blank" rel="noreferrer">MCA form guidance</a>
        </section>}
        {profile && <button className="secondary" disabled={!!busy || !companyId || (!!financialYear && !isFinancialYear(financialYear))} onClick={() => void load()}>{busy === "load" ? "Loading verified data…" : "Load reviewed MCA / ROC data"}<Mark name="arrow"/></button>}
        {data && data.company.id === companyId && !!(data.reviewedFields?.length || Object.keys(data.verifiedValues).length) && <section className="readiness">
          <h3>Reviewed MCA / ROC values</h3>
          <p>Click Copy beside a verified value, then paste into the matching field.</p>
          {profile?.financialYearRequired && <details><summary>Manual steps and documents</summary>
            {profile.manualSteps?.map(step=><p key={step}>{step}</p>)}
            {profile.requiredDocuments.map(doc=><p key={doc.docType}>{doc.label} · {attachmentStatus(doc,data.verifiedValues)} {doc.conditionNote}</p>)}
          </details>}
          <div style={{maxHeight:210,overflowY:"auto"}}>
            {(data.reviewedFields?.length ? data.reviewedFields : Object.entries(data.verifiedValues).map(([key,value])=>({key,label:data.formMapping.fields.find(field=>field.fieldKey===key)?.fieldLabel ?? key,value}))).map(field => <div key={field.key} style={{display:"flex",alignItems:"center",gap:8,padding:"6px 0"}}>
              <div style={{flex:1,minWidth:0}}><span className="small-label">{field.label}</span>
                {profile?.financialYearRequired && <small style={{display:"block"}}>{profile.fields.find(f=>f.fieldKey===field.key)?.section}</small>}
                <div style={{userSelect:"all",overflowWrap:"anywhere"}}>{field.value}</div></div>
              <button type="button" className="secondary" style={{width:"auto",padding:"5px 9px"}} disabled={page==="mca" && data.isSyntheticPocData} onClick={async()=>{try{await navigator.clipboard.writeText(String(field.value));setCopyStatus("Copied "+field.label+". Paste into the matching field.");}catch{setCopyStatus("Copy unavailable. Select the value and press Command+C.");}}}>Copy</button>
            </div>)}
          </div>
          {copyStatus && <p role="status">{copyStatus}</p>}
          {page==="mca" && <p>DIR-12 autofill includes CIN when uniquely identified. Review all populated values.</p>}
        </section>}
        {data && <section className="readiness">
          {data.isSyntheticPocData && <div className="notice warning">Sample data · Visual preview only on MCA</div>}
          <div className="readiness-top"><div><span className="small-label">VERIFIED FIELD COMPLETENESS</span><strong>{data.validation.completenessScore}%</strong></div><span className={data.validation.isValid ? "ready" : "review"}>{data.validation.isValid ? "Supported checks passed" : "Needs review"}</span></div>
          <div className="progress"><span style={{ width: Math.max(0, Math.min(100, data.validation.completenessScore)) + "%" }}/></div>
          <p>{data.filing.formType} · {data.filing.financialYear} · {data.filing.formVersion}</p>
          {((localWorkspace && page === "test") || page === "mca") && form === "DIR-12" && <button className="primary" disabled={!!busy || !data.validation.isValid} onClick={() => void fill()}>{busy === "fill" ? "Filling…" : (page==="mca" && (data.isSyntheticPocData || /placeholder|sample|synthetic/i.test(data.company.name)) ? "Preview sample autofill" : "Autofill visible fields")}<Mark name="arrow"/></button>}
          {error && <div className="notice error" role="alert">{error}</div>}
        </section>}
        <div className="page-status"><Mark name="globe"/><span>{page === "mca" ? "MCA portal detected" : page === "test" ? "Local test form detected" : "Open an MCA form in the active tab"}</span></div>
        {report && <section className="readiness"><h3>{report.pausedForReview ? "Review required" : "Autofill completed"}</h3><div className="report-grid">{[["Filled",report.filled],["Skipped",report.skipped],["Unmatched",report.unmatched],["Ambiguous",report.ambiguous]].map(([label, values]) => <div key={label as string}><strong>{values.length}</strong><span>{label as string}</span></div>)}</div>{report.pausedForReview && <span className="small-label">Review unmatched or ambiguous fields manually.</span>}</section>}
        <div className="actions"><button className="text-button" onClick={() => { if (localWorkspace) void connect(); else { void chrome.storage.session.remove("officeAccessToken");setToken("");setCompanies([]);setData(null);setReport(null);setCompanyId(""); } }} disabled={!!busy}>{localWorkspace ? "Refresh companies" : "Sign out"}</button></div>
      </div>}
    </section>
    <footer><Mark name="shield"/><span>Review before submission. OTP, CAPTCHA and DSC remain manual.</span></footer>
  </main>;
}
