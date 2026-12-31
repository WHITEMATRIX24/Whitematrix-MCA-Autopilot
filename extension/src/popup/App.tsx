import { useCallback, useEffect, useState } from "react";
import { attachmentStatus, formCatalog, isFinancialYear, listFormProfiles, type FormMappingDefinition, type ValidationResult } from "@mca-autopilot/schemas";
import type { AutofillReport } from "../content/autofill.js";
import { aoc4Target, fillAoc4Draft, type Aoc4Result } from "../content/aoc4.js";
import { saveMcaDraft } from "../content/mcaDraftSave.js";
import { fetchApprovedAoc4, parseApprovedAoc4, type ApprovedAoc4 } from "../aoc4Approval.js";
import "./popup.css";
import { connectContentScript } from "./connection.js";
import { findPilotTab, pilotRequest } from "./localPilot.js";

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
    brand: <><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12.5 9 5 9-5"/><path d="m3 17 9 5 9-5"/></>,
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
  const [form,setForm] = useState("AOC-4");
  const [financialYear,setFinancialYear] = useState("");
  const profile = listFormProfiles().find(profile=>profile.formType===form);
  const catalogEntry = formCatalog.find(entry=>entry.formType===form);
  const yearQuery = profile?.financialYearRequired && financialYear
    ? "?financialYear="+encodeURIComponent(financialYear) : "";
  const [companyId, setCompanyId] = useState("");
  const [data, setData] = useState<AutofillResponse | null>(null);
  const [approved, setApproved] = useState<ApprovedAoc4 | null>(null);
  const [aoc4Report, setAoc4Report] = useState<Aoc4Result[] | null>(null);
  const checkpoint = aoc4Report?.find(({ id }) => id === -1);
  const fieldResults = aoc4Report?.filter(({ id }) => id > 0);
  const [copyStatus,setCopyStatus] = useState("");
  const [report, setReport] = useState<AutofillReport | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"connect" | "load" | "fill" | null>(localWorkspace ? "connect" : null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [page, setPage] = useState<"mca" | "test" | "other">("other");
  const [linkedForm, setLinkedForm] = useState("");
  const [pilotTab, setPilotTab] = useState<number | null>(null);

  const connect = useCallback(async (credentials?: { email: string; password: string }, savedToken?: string) => {
    setError(""); setBusy("connect"); setToken(""); setData(null); setReport(null); setApproved(null); setAoc4Report(null);
    setPilotTab(null);
    try {
      if (localWorkspace) {
        const tabId = await findPilotTab();
        if (tabId !== undefined) {
          const { status, data, selected } = await pilotRequest(chrome, tabId);
          if (status !== 200 || !Array.isArray(data?.companies)) throw new Error("Refresh the local Employee workspace and sign in again.");
          setPilotTab(tabId);
          setToken("local-pilot-employee");
          setForm("AOC-4");
          setCompanies(data.companies);
          setCompanyId(data.companies.find((company: CompanyOption) => company.id === selected?.company)?.id ?? data.companies[0]?.id ?? "");
          setFinancialYear(selected?.year ?? "");
          return;
        }
      }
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
      setError(err instanceof Error && err.message !== "Failed to fetch" ? err.message : localWorkspace
        ? "Open one signed-in Employee tab at http://127.0.0.1:4188, then retry. Keep that tab open while using the extension."
        : "Cannot reach your workspace. Check that the server is running and retry.");
    } finally { setBusy(null); setPassword(""); }
  }, []);

  useEffect(() => {
    let active = true;
    if (localWorkspace) void connect();
    else void chrome.storage.session.get("officeAccessToken").then(({ officeAccessToken }) => { if (active && typeof officeAccessToken === "string") void connect(undefined, officeAccessToken); }).catch(() => {});
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      if (!active || !tab?.url) return;
      const url = new URL(tab.url);
      if (isMca(url)) {
        if (url.pathname.endsWith("/extract-of-auditor-standalone.html")) setLinkedForm("Extract of Auditor’s Report");
        if (url.pathname.endsWith("/form-extract-of-boards-report.html")) setLinkedForm("Extract of Board’s Report");
      }
      setPage(isMca(url) ? "mca" : (["localhost", "127.0.0.1"].includes(url.hostname) && /\/(dir12|aoc4)-mock\.html$/.test(url.pathname)) ? "test" : "other");
    }).catch(() => {});
    return () => { active = false; };
  }, [connect]);

  async function currentApproval() {
    if (pilotTab === null) return fetchApprovedAoc4(API_BASE, token, companyId, financialYear);
    const { status, data } = await pilotRequest(chrome, pilotTab, { companyId, year: financialYear });
    return parseApprovedAoc4(status, data, companyId, financialYear);
  }

  async function load() {
    if (!token || !companyId || !profile) return;
    setBusy("load"); setError(""); setData(null); setReport(null); setApproved(null); setAoc4Report(null);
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

  async function fillApproved() {
    if (!token || !companyId || !isFinancialYear(financialYear)) return;
    setBusy("fill"); setError(""); setAoc4Report(null);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id === undefined || !tab.url) throw new Error("Open an AOC-4 draft in the active tab.");
      if (!aoc4Target(tab.url, localWorkspace)) throw new Error("Open the AOC-4 draft in the active tab.");
      const fresh = await currentApproval();
      if (fresh.cin !== companies.find((company) => company.id === companyId)?.cin) throw new Error("The approved CIN does not match this company.");
      setApproved(fresh);
      const target = { tabId: tab.id, frameIds: [0] };
      async function verifyActiveTab() {
        const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (active?.id !== tab.id || active.url !== tab.url) throw new Error("The draft changed tabs or navigated away.");
      }
      async function verifyApproval() {
        const current = await currentApproval();
        if (current.filingId !== fresh.filingId || current.revision !== fresh.revision || current.datasetHash !== fresh.datasetHash) {
          throw new Error("The CA approval changed. Autofill stopped before saving or filling further fields.");
        }
      }
      const saved: string[] = [];
      const report = new Map<number, Aoc4Result>();
      const period: [string, string] = [7, 8].map((id) => fresh.fields.find((field) => field.id === id)?.value ?? "") as [string, string];
      for (let pass = 0; pass < 6; pass++) {
        if (pass > 0) await verifyApproval();
        await verifyActiveTab();
        const [frame] = await chrome.scripting.executeScript({ target, func: fillAoc4Draft,
          args: [{ approved: fresh, url: tab.url, mode: "extension" }],
        });
        if (!frame?.result) throw new Error("Chrome lost access to the AOC-4 draft.");
        for (const item of frame.result) {
          if (item.id > 0 && !(report.get(item.id)?.status === "filled" && item.status === "matching")) report.set(item.id, item);
        }
        setAoc4Report([...report.values()]);
        const blocker = frame.result.find((result) => result.id === 0);
        if (blocker) throw new Error(blocker.reason);
        if (!frame.result.some(({ status }) => status === "filled" || status === "matching")) {
          setAoc4Report([...report.values(), { id: -1, status: "skipped", reason: "No approved fields could be confirmed in this section. Draft Save was paused." }]);
          break;
        }
        await verifyApproval();
        await verifyActiveTab();
        const [save] = await chrome.scripting.executeScript({ target, func: saveMcaDraft,
          args: [{ url: tab.url, saved, cin: fresh.cin, period }],
        });
        if (!save?.result) throw new Error("MCA did not report what happened after draft Save. Check the page before retrying.");
        if (save.result.checkpoint) saved.push(save.result.checkpoint);
        if (save.result.state !== "saved" || save.result.message) {
          const message = [saved.length ? `Saved ${saved.length} draft section${saved.length === 1 ? "" : "s"}.` : null,
            save.result.message].filter(Boolean).join(" ");
          setAoc4Report([...report.values(), { id: -1, status: "skipped", reason: message }]);
          break;
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "AOC-4 filling stopped.");
    } finally { setBusy(null); }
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
      <div className="intro"><h2>{token ? "Prepare a filing" : localWorkspace ? "Your filing workspace" : "Sign in"}</h2><p>{token ? "Choose a client and load CA-verified information." : localWorkspace ? "Automatically connecting to your local workspace." : "Use your office account to access verified company information."}</p></div>
      {error && <div className="notice error" role="alert">{error}</div>}
      {!token ? localWorkspace ? <button className="primary" disabled={!!busy} onClick={() => void connect()}>{busy ? "Connecting…" : "Retry connection"}<Mark name="refresh"/></button> :
      <form className="stack" onSubmit={e => { e.preventDefault(); void connect({ email, password }); }}>
        <label>Work email<input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@yourfirm.com"/></label>
        <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)}/></label>
        <button className="primary" disabled={!!busy}>{busy ? "Signing in…" : "Sign in"}<Mark name="arrow"/></button>
      </form> : <div className="stack">
        <label>Client company<select aria-label="Client company" value={companyId} disabled={!!busy || !companies.length} onChange={e => { setCompanyId(e.target.value); setData(null); setReport(null); setApproved(null); setAoc4Report(null); setError(""); }}>
          {!companies.length && <option value="">No active companies</option>}{companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>{selected && <span className="cin">{selected.cin}</span>}</label>
        <label>Filing form<select value={form} disabled={!!busy || pilotTab !== null} onChange={e=>{setForm(e.target.value);setFinancialYear("");setData(null);setReport(null);setApproved(null);setAoc4Report(null);setError("")}}>
          <optgroup label="Filing assistance">{listFormProfiles().map(profile=>
            <option key={profile.formType} value={profile.formType}>{profile.formType}</option>)}</optgroup>
          {(["company","llp"] as const).map(entity=><optgroup key={entity} label={entity==="company"?"Company reference":"LLP reference"}>
            {formCatalog.filter(entry=>entry.entity===entity && !listFormProfiles().some(p=>p.formType===entry.formType)).map(entry=>
              <option key={entry.formType} value={entry.formType}>{entry.formType}</option>)}
          </optgroup>)}
        </select></label>
        {profile?.financialYearRequired && <label>Financial year<input placeholder="2025-26" value={financialYear}
          disabled={!!busy} onChange={e=>{setFinancialYear(e.target.value.trim());setData(null);setApproved(null);setAoc4Report(null)}}/></label>}
        {!profile && catalogEntry && <section className="readiness">
          <p>{catalogEntry.workflow==="xbrl" ? "Prepare and validate the instance document in MCA’s XBRL utility." : "Prepare this filing on MCA using the official instructions."}</p>
          {catalogEntry.guidance && <p>{catalogEntry.guidance}</p>}
          <a href={catalogEntry.source} target="_blank" rel="noreferrer">MCA form guidance</a>
        </section>}
        {form === "AOC-4" && !linkedForm && <button className="primary" disabled={!!busy || page === "other" || !companyId || !isFinancialYear(financialYear)} onClick={() => void fillApproved()}>{busy === "fill" ? "Filling…" : "Autofill approved AOC-4"}<Mark name="arrow"/></button>}
        {form === "AOC-4" && linkedForm && <p className="readiness">{linkedForm} detected. Autofill mappings for this linked form are still pending.</p>}
        {profile && form !== "AOC-4" && <button className="secondary" disabled={!!busy || !companyId || (profile.financialYearRequired && !isFinancialYear(financialYear))} onClick={() => void load()}>{busy === "load" ? "Loading verified data…" : "Load reviewed MCA / ROC data"}<Mark name="arrow"/></button>}
        {approved && <section className="readiness">
          <h3>CA-approved AOC-4 · FY {approved.year}</h3>
          <p>Autofill fills approved fields and saves verified draft sections. Uploads, signing and submission are manual.</p>
          {checkpoint && <p role="status">{checkpoint.reason}</p>}
          {fieldResults && <details><summary>{fieldResults.filter(({ status }) => status === "filled").length} filled · {fieldResults.filter(({ status }) => status === "matching").length} already matched · {fieldResults.filter(({ status }) => status === "skipped").length} skipped · {fieldResults.filter(({ status }) => status === "needs_review").length} could not be filled</summary>
            <ul>{fieldResults.filter(({ status }) => status === "needs_review" || status === "skipped").map(({ id, reason }) =>
              <li key={id}>{approved.fields.find((field) => field.id === id)?.label ?? `Field ${id}`} · {reason}</li>)}</ul>
          </details>}
        </section>}
        {data && data.company.id === companyId && !!(data.reviewedFields?.length || Object.keys(data.verifiedValues).length) && <section className="readiness">
          <h3>Reviewed MCA / ROC values</h3>
          <p>Click Copy beside a verified value, then paste into the matching field.</p>
          {profile?.financialYearRequired && <details><summary>Manual steps and documents</summary>
            {profile.manualSteps?.map(step=><p key={step}>{step}</p>)}
            {profile.requiredDocuments.map(doc=><p key={doc.docType}>{doc.label}: {attachmentStatus(doc,data.verifiedValues)} {doc.conditionNote}</p>)}
          </details>}
          <div className="values">
            {(data.reviewedFields?.length ? data.reviewedFields : Object.entries(data.verifiedValues).map(([key,value])=>({key,label:data.formMapping.fields.find(field=>field.fieldKey===key)?.fieldLabel ?? key,value}))).map(field => <div key={field.key} className="value">
              <div><span className="small-label">{field.label}</span>
                {profile?.financialYearRequired && <small>{profile.fields.find(f=>f.fieldKey===field.key)?.section}</small>}
                <div className="copyable">{field.value}</div></div>
              <button type="button" className="secondary compact" aria-label={"Copy "+field.label} disabled={page==="mca" && data.isSyntheticPocData} onClick={async()=>{try{await navigator.clipboard.writeText(String(field.value));setCopyStatus("Copied "+field.label+". Paste into the matching field.");}catch{setCopyStatus("Copy unavailable. Select the value and press Command+C.");}}}>Copy</button>
            </div>)}
          </div>
          {copyStatus && <p role="status">{copyStatus}</p>}
          {page==="mca" && <p>DIR-12 autofill includes CIN when uniquely identified. Review all populated values.</p>}
        </section>}
        {data && <section className="readiness">
          {data.isSyntheticPocData && <div className="notice warning">Sample data. On MCA this is a visual preview only.</div>}
          <div className="readiness-top"><div><span className="small-label">Verified fields complete</span><strong>{data.validation.completenessScore}%</strong></div><span className={data.validation.isValid ? "ready" : "review"}>{data.validation.isValid ? "Supported checks passed" : "Needs review"}</span></div>
          <div className="progress"><span style={{ width: Math.max(0, Math.min(100, data.validation.completenessScore)) + "%" }}/></div>
          <p>{data.filing.formType}, FY {data.filing.financialYear}, version {data.filing.formVersion}</p>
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
