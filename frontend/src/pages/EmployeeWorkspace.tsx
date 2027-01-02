import {ImportAoc,type Identity} from "./ImportAoc.js";
import {Checks} from "./Checks.js";
import {Master} from "./Master.js";
import { BadgeCheck, Building2, ClipboardCheck, FolderOpen, House, ListChecks, Undo2, Users, CircleAlert, CircleCheck } from "lucide-react";
import { useRef, useCallback, useEffect, useState } from "react";
import { attachmentStatus, getFormMapping, isFinancialYear } from "@mca-autopilot/schemas";
import {
  createCompany,
  fetchCompanyDocuments,
  fetchCompanyFacts,
  fetchEmployeeApprovalStatus,
  fetchExtractionReview,
  fetchJobStatus,
  fetchLiveCompanies,
  fetchServerHealth,
  promoteFieldToFact,
  submitFieldReview,
  triggerDocumentExtraction,
  uploadCompanyDocument,
  removeCompanyDocument,
  SAMPLE_TOKEN,
  type EmployeeApprovalStatus,
  type CreateCompanyInput,
  listAccounts,
} from "../api/client.js";
import { Sidebar, type NavGroup } from "../components/layout/Sidebar.js";
import { Topbar } from "../components/layout/Topbar.js";
import { AccountsPage } from "./AccountsPage.js";
import { PageTransition } from "../components/layout/PageTransition.js";
import { FilingFlow } from "../components/ui/FilingFlow.js";
import { EMPLOYEE_SCREENS, employeePath, type Session } from "../routes.js";
import { CompanyDocumentsPage } from "./CompanyDocumentsPage.js";
import { CompanyFactsPage } from "./CompanyFactsPage.js";
import { CompanyStartPage } from "./CompanyStartPage.js";
import { CoverageDashboard } from "./CoverageDashboard.js";
import { DashboardPage } from "./DashboardPage.js";
import { EmployeeReviewPage } from "./EmployeeReviewPage.js";
import { ExtractionWorkspacePage } from "./ExtractionWorkspacePage.js";
import type {
  AppScreen, ReviewFilter,
  CompanyRecord,
  DocumentRecord,
  ExtractionFieldItem,
  VerifiedCompanyFact,
} from "../types/workspace.js";

const NAV = [
  { group: "Dashboard and companies", items: [
    { id: "dashboard", label: "Overview", short: "Overview", icon: House },
    { id: "select", label: "Select company", short: "Company", icon: Building2 },
    { id: "master", label: "Company profile", short: "Profile", icon: BadgeCheck },
    { id: "facts", label: "Saved company details", short: "Saved", icon: ClipboardCheck },
  ] },
  { group: "AOC-4 filing", items: [
    { id: "documents", label: "Upload documents", short: "Documents", icon: FolderOpen },
    { id: "employee_review", label: "Review filing", short: "Review", icon: ListChecks },
  ] },
] satisfies NavGroup<AppScreen>[];
const ACCOUNTS: NavGroup<AppScreen> = { group: "People", items: [{ id: "accounts", label: "Accounts", short: "Accounts", icon: Users }] };

const pilot = import.meta.env.VITE_PILOT === "true";
const LAST = "mca-employee-filing";
function lastFiling(): { company?: string; year?: string } {
  try { return JSON.parse(sessionStorage.getItem(LAST) ?? "{}"); } catch { return {}; }
}

interface EmployeeWorkspaceProps {
  session: Session;
  path: string;
  go: (path: string) => void;
  light: boolean;
  toggleLight: () => void;
  onSignOut: () => void;
}

export function EmployeeWorkspace({ session, path, go, light, toggleLight, onSignOut }: EmployeeWorkspaceProps) {
  const sample = session.accessToken === SAMPLE_TOKEN;
  const activeScreen = EMPLOYEE_SCREENS.find(([slug]) => path === `/employee/${slug}`)![1];
  const admin = session.role === "admin";
  const [requests, setRequests] = useState(0);
  // The menu shows an administrator how many account requests are waiting. The Accounts page reports any problem.
  useEffect(() => {
    if (admin) listAccounts(session.accessToken).then((all) => setRequests(all.filter((a) => a.waiting).length), () => {});
  }, [admin, session.accessToken]);
  const [approval, setApproval] = useState<EmployeeApprovalStatus | null>(null);
  const [reviewFilter,setReviewFilter] = useState<ReviewFilter>("all");
  const [liveApiConnected, setLiveApiConnected] = useState(false);
  const [liveToken, setLiveToken] = useState<string | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>("");
  const [targetForm,setTargetForm] = useState("AOC-4");
  const [financialYear,setFinancialYear] = useState(() => lastFiling().year || "2025-26");
  const profile = getFormMapping(targetForm);
  const activeTarget = useRef({company:"",form:"",year:""});
  activeTarget.current = {company:selectedCompanyId,form:targetForm,year:financialYear};
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [fields, setFields] = useState<ExtractionFieldItem[]>([]);
  const approvedAnswers = Object.fromEntries(fields.filter(field=>
    field.validationStatus==="valid" && ["approved","edited"].includes(field.reviewStatus)
  ).map(field=>[field.fieldKey,field.verifiedValue ?? undefined]));
  const [facts, setFacts] = useState<VerifiedCompanyFact[]>([]);
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(null);

  const refreshLiveCompanyData = useCallback(
    async (token: string, companyId: string) => {
      if (!companyId) return;
      const {form,year} = activeTarget.current;
      const [docs, review, companyFacts, filingStatus] = await Promise.all([
        isFinancialYear(year) ? fetchCompanyDocuments(token, companyId, year) : Promise.resolve([]),
        isFinancialYear(year) ? fetchExtractionReview(token, companyId, form, year) : Promise.resolve({fields:[]}),
        fetchCompanyFacts(token, companyId),
        // The status banner is extra: the workspace still opens without it.
        isFinancialYear(year) ? fetchEmployeeApprovalStatus(token, companyId, year).catch(() => null) : null,
      ]);
      if (year !== activeTarget.current.year || form !== activeTarget.current.form || companyId !== activeTarget.current.company) return;
      setDocuments(docs);
      setFields(review.fields);
      setFacts(companyFacts);
      setApproval(filingStatus);
      if (docs.length > 0) {
        setActiveDocumentId((prev) =>
          prev && docs.some((d) => d.id === prev) ? prev : docs[0].id,
        );
      } else {
        setActiveDocumentId(null);
      }
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    async function connectLive() {
      setLiveError(null);
      try {
        if (!sample) await fetchServerHealth();
        const token = session.accessToken;
        const liveCompanies = await fetchLiveCompanies(token);
        if (!cancelled) {
          setLiveApiConnected(true);
          setLiveToken(token);
          setCompanies(liveCompanies);
          if (liveCompanies.length > 0) {
            const firstId = (liveCompanies.find((c) => c.id === lastFiling().company) ?? liveCompanies[0]).id;
            activeTarget.current = { ...activeTarget.current, company: firstId };
            setSelectedCompanyId(firstId);
            await refreshLiveCompanyData(token, firstId);
          } else {
            setSelectedCompanyId("");
            setDocuments([]);
            setFields([]);
            setFacts([]);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setLiveApiConnected(false);
          setLiveToken(null);
          setCompanies([]);
          setDocuments([]);
          setFields([]);
          setFacts([]);
          setLiveError(
            err instanceof Error
              ? err.message
              : "Unable to connect to live backend or PostgreSQL.",
          );
        }
      }
    }
    void connectLive();
    return () => {
      cancelled = true;
    };
  }, [refreshLiveCompanyData, session.accessToken, sample]);

  useEffect(() => {
    if (!selectedCompanyId) return;
    try { sessionStorage.setItem(LAST, JSON.stringify({ company: selectedCompanyId, year: financialYear })); }
    catch { /* The selection lasts until reload when storage is off. */ }
  }, [selectedCompanyId, financialYear]);

  useEffect(() => {
    if (!liveToken || !selectedCompanyId) return;
    void refreshLiveCompanyData(liveToken, selectedCompanyId).catch((err) => {
      setLiveError(err instanceof Error ? err.message : "Failed to load company data.");
    });
  }, [liveToken, selectedCompanyId, targetForm, financialYear, refreshLiveCompanyData]);

  // Follows files still being read after a reload, when the upload that started them is gone.
  const reading = documents.some((d) => ["queued", "scanning", "processing", "ocr_completed"].includes(d.processingStatus));
  useEffect(() => {
    if (!reading || !liveToken) return;
    const timer = setInterval(() => void refreshLiveCompanyData(liveToken, selectedCompanyId).catch(() => {}), 4000);
    return () => clearInterval(timer);
  }, [reading, liveToken, selectedCompanyId, refreshLiveCompanyData]);

  useEffect(() => {
    if (activeScreen !== "dashboard" || !liveToken || !selectedCompanyId || !isFinancialYear(financialYear)) return;
    let active = true;
    const refreshStatus = async () => {
      const status = await fetchEmployeeApprovalStatus(liveToken, selectedCompanyId, financialYear).catch(() => null);
      if (active && status) setApproval(status);
    };
    void refreshStatus();
    const timer = window.setInterval(() => void refreshStatus(), 10_000);
    window.addEventListener("focus", refreshStatus);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshStatus);
    };
  }, [activeScreen, liveToken, selectedCompanyId, financialYear]);

  async function handleCreateCompany(payload: CreateCompanyInput) {
    setLiveError(null);
    setStatusNotice(null);

    if (!liveToken) throw new Error("The workspace is not connected.");
    const created = await createCompany(liveToken, payload);
    setCompanies(await fetchLiveCompanies(liveToken));
    selectCompany(created.id);
    setStatusNotice(`Added ${created.name} (${created.cin}).`);
  }

  async function handleRemoveDocument(id: string) {
    if (!liveToken) throw new Error("Sign in to remove a file.");
    await removeCompanyDocument(liveToken,selectedCompanyId,id);
    setDocuments(prev=>prev.filter(d=>d.id!==id));
    setActiveDocumentId(prev=>prev===id ? null : prev);
    setFields(prev=>prev.map(field=>{
      const candidates=field.candidates.filter(c=>c.documentId!==id);
      if (field.sourceDocumentId!==id && (field.reviewStatus!=="pending" || candidates.length===field.candidates.length))
        return {...field,candidates};
      const first=candidates[0];
      return {...field,candidates,verifiedValue:null,reviewedAt:null,reviewedBy:null,
        reviewStatus:"pending", validationStatus:first?"uncertain":"missing",
        validationMessage:first?"Review remaining evidence.":"No active source remains.",
        extractedValue:first?.extractedValue??null, sourceDocumentId:first?.documentId??null,
        sourceDocumentName:first?.documentName??null,pageNumber:first?.pageNumber??null,
        confidenceScore:first?.confidenceScore??null,evidenceSnippet:first?.evidenceSnippet??null};
    }));
    await refreshLiveCompanyData(liveToken,selectedCompanyId)
      .catch(()=>setLiveError("Document removed. Refresh to update the review list."));
  }

  async function importForm(file:File,data:Identity){
    if(!liveToken)throw Error("Local connection unavailable.");
    let company=companies.find(c=>c.cin===data.cin);
    if(!company){
      const {year,...identity}=data;
      company=await createCompany(liveToken,{...identity,financialYearEnd:"03-31"});
      setCompanies(prev=>[company!,...prev]);
    }
    setFields([]);setDocuments([]);setFacts([]);setActiveDocumentId(null);
    setSelectedCompanyId(company.id);setFinancialYear(data.year);
    await (await handleUploadDocument(file,"previous_roc_filing",company.id,data.year)).read();
    if(activeTarget.current.company===company.id&&activeTarget.current.year===data.year)navigate("employee_review");
  }
  async function handleUploadDocument(file: File, docType: string, companyId=selectedCompanyId,year=financialYear) {
    if (!liveToken || !companyId) throw new Error("Select a company before uploading.");
    if (profile.financialYearRequired && !isFinancialYear(year)) {
      throw new Error("Select a financial year before uploading.");
    }
    setLiveError(null);
    try {
      const { documentId, jobId } = await uploadCompanyDocument(
        liveToken,
        companyId,
        file,
        docType,
        targetForm,
        profile.financialYearRequired ? year : "",
      );
      if(activeTarget.current.company===companyId && activeTarget.current.year===year)setActiveDocumentId(documentId);
      await refreshLiveCompanyData(liveToken, companyId);
      // The server reads files one at a time, so the caller sends them all before waiting for the first.
      return { read: () => followJob(liveToken, jobId, companyId, year) };
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : "Upload failed.");
      throw err;
    }
  }

  async function followJob(liveToken: string, jobId: string, companyId: string, year: string) {
    try {
      for (let i = 0; i < 300; i += 1) {
        await new Promise((r) => setTimeout(r, 800));
        const job = await fetchJobStatus(liveToken, jobId);
        if (job.status === "completed" || job.status === "failed" || i === 299) await refreshLiveCompanyData(liveToken, companyId);
        if (job.status === "completed") {
          if (activeTarget.current.company === companyId && activeTarget.current.year===year && job.resultSummary?.formType) {
            setTargetForm(job.resultSummary.formType);
            setFinancialYear(job.resultSummary.financialYear ?? "");
          }
          break;
        }
        if(i===299 && job.status!=="failed")throw Error("Still processing. Reopen Documents to check progress.");
        if (job.status === "failed") {
          throw new Error(job.errorMessage ?? "Document OCR/extraction failed.");
        }
      }
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : "This document could not be read.");
      throw err;
    }
  }

  async function handleTriggerExtraction(documentId: string) {
    if (!liveToken || !selectedCompanyId) return;
    setLiveError(null);
    try {
      const { jobId } = await triggerDocumentExtraction(liveToken, selectedCompanyId, documentId);
      await refreshLiveCompanyData(liveToken, selectedCompanyId);
      for (let i = 0; i < 300; i += 1) {
        await new Promise((r) => setTimeout(r, 800));
        const job = await fetchJobStatus(liveToken, jobId);
        if (job.status === "completed" || job.status === "failed" || i === 299) {
          await refreshLiveCompanyData(liveToken, selectedCompanyId);
          break;
        }
      }
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : "Extraction retry failed.");
    }
  }

  async function handleApproveField(fieldId: string, candidateId?: string) {
    if (!liveToken) return;
    const field = fields.find((f) => f.id === fieldId);
    if (!field) return;
    await submitFieldReview(liveToken, field.filingId, field.fieldKey, {
      action: "select",
      candidateId,
    });
    await refreshLiveCompanyData(liveToken, selectedCompanyId);
  }

  async function handleCorrectField(fieldId: string, correctedValue: string) {
    if (!liveToken) return;
    const field = fields.find((f) => f.id === fieldId);
    if (!field) return;
    await submitFieldReview(liveToken, field.filingId, field.fieldKey, {
      action: "correct",
      correctedValue,
    });
    await refreshLiveCompanyData(liveToken, selectedCompanyId);
  }

  async function handleRejectField(fieldId: string) {
    if (!liveToken) return;
    const field = fields.find((f) => f.id === fieldId);
    if (!field) return;
    await submitFieldReview(liveToken, field.filingId, field.fieldKey, {
      action: "reject",
    });
    await refreshLiveCompanyData(liveToken, selectedCompanyId);
  }

  async function handlePromoteToFact(fieldId: string) {
    const field = fields.find((f) => f.id === fieldId);
    if (!field || !field.verifiedValue) return;
    if (field.reviewStatus !== "approved" && field.reviewStatus !== "edited") return;

    if (!liveToken) return;
    await promoteFieldToFact(liveToken, field.filingId, field.fieldKey);
    await refreshLiveCompanyData(liveToken, selectedCompanyId);
  }

  function selectCompany(id: string) {
    if (id === selectedCompanyId) return;
    setFields([]);setDocuments([]);setFacts([]);setApproval(null);setSelectedCompanyId(id);
  }

  function navigate(screen:AppScreen, filter:ReviewFilter="all") {
    setReviewFilter(filter);
    go(employeePath(screen));
  }

  const companyFacts = facts.filter((f) => f.companyId === selectedCompanyId);
  const conflictCount = fields.filter((f) => f.validationStatus === "conflict").length;
  const awaitingReviewCount = fields.filter(f => f.reviewStatus==="pending" && (f.candidates.length || f.validationStatus==="conflict")).length;

  const yearPanel = profile.financialYearRequired && (
            <section className="ledger p-5 mb-4">
              <label className="flex flex-wrap items-center gap-3 font-medium">Financial year
                <input className="w-32" placeholder="2025-26"
                  value={financialYear} onChange={event=>{
                    setFields([]);
                    setDocuments([]);setFinancialYear(event.target.value.trim());
                  }} />
              </label>
              {!financialYear && <p className="muted">Choose a year to view its documents and review.</p>}
              <details className="mt-4">
                <summary>Documents and filing steps</summary>
                <ul className="mt-3 list-disc pl-5 space-y-1">{profile.requiredDocuments.map(doc=>
                  <li key={doc.docType}>{doc.label} · {attachmentStatus(doc,approvedAnswers)}{doc.conditionNote ? " · "+doc.conditionNote : ""}</li>)}</ul>
                {profile.manualSteps?.map(step=><p key={step} className="muted">{step}</p>)}
                {!!profile.linkedForms?.length && <div className="mt-3">
                  <h3 className="font-semibold">Linked filings</h3>
                  {profile.linkedForms.map(link=>{
                    const condition = link.when;
                    const approved = condition && approvedAnswers[condition.field];
                    const status = link.note ?? (condition ? !approved ? "Check applicability" :
                      approved === condition.equals ? "Required by reviewed answer" : "Reviewed answer does not trigger this link" : "Required");
                    return <p key={link.formType}>{link.formType} · {status}</p>;
                  })}
                </div>}
                {profile.sources?.map((source,index)=><a className="review-link inline-flex mr-2 mt-2"
                  key={source} href={source} target="_blank" rel="noreferrer">{index===0?"MCA instructions":"MCA filing FAQ"}</a>)}
              </details>
            </section>
  );

  if (pilot && liveError && !liveToken) return <main className="grid min-h-dvh place-content-center justify-items-center gap-3 p-8 text-center"><h1 className="text-2xl font-semibold">MCA Autopilot</h1><p>{liveError}</p><button className="action" onClick={() => window.location.reload()}>Try again</button></main>;
  return (
    <div data-theme={light?"light":"dark"} className="workspace flex h-dvh overflow-hidden">
      <Sidebar
        label="Employee workspace"
        groups={admin ? [...NAV, ACCOUNTS] : NAV}
        active={activeScreen}
        onNavigate={navigate}
        home={() => navigate("dashboard")}
        badges={{ accounts: requests }}
      />

      <div className="flex flex-1 flex-col min-w-0 min-h-0">
        <Topbar
          light={light}
          toggleLight={toggleLight}
          conflicts={conflictCount}
          pending={awaitingReviewCount}
          openReview={()=>navigate("employee_review")}
          filing={targetForm}
          changeFiling={form=>{setFields([]);setFinancialYear("");setTargetForm(form)}}
          companies={companies}
          selectedCompanyId={selectedCompanyId}
          onSelectCompany={selectCompany}
          sample={sample}
          name={session.name}
          onSignOut={onSignOut}
          liveApiConnected={liveApiConnected}
        />

        <PageTransition page={activeScreen} order={EMPLOYEE_SCREENS.findIndex(([, id]) => id === activeScreen)}>
          {pilot&&liveToken&&activeScreen==="documents"&&<ImportAoc token={liveToken} companies={companies} save={importForm}/>}
          {liveError && <div role="alert" className="note mb-4" data-tone="bad"><CircleAlert size={18}/><p>{liveError}</p></div>}
          {statusNotice && <div role="status" className="note mb-4" data-tone="ok"><CircleCheck size={18}/><p>{statusNotice}</p>
            <button className="quiet small" onClick={() => setStatusNotice(null)}>Dismiss</button></div>}

          {activeScreen === "dashboard" && (
            <DashboardPage
              documents={documents.filter(d=>d.companyId===selectedCompanyId)}
              fields={fields.filter(f=>f.candidates.length||f.verifiedValue)}
              filing={targetForm}
              onReview={id=>{setActiveDocumentId(id);navigate("employee_review")}}
              onNavigate={navigate}
            >{approval && <section className="ledger p-5 mb-5">
              <FilingFlow status={approval.status} />
              {approval.status === "ready_for_filing" && <div className="mt-4 flex flex-wrap items-center gap-3">
                <CircleCheck size={17} /><p className="flex-1 min-w-52"><strong>Approved by the CA.</strong> The approved values are ready to use.</p>
                <button className="action" onClick={()=>navigate("employee_review")}>Open approved filing</button>
              </div>}
              {approval.status === "returned_for_correction" && <div role="alert" className="mt-4 flex flex-wrap items-center gap-3">
                <Undo2 size={17}/><p className="flex-1 min-w-52"><strong>Returned by the CA.</strong> {approval.latestReturn?.snapshot.remarks}</p>
                <button className="action" onClick={()=>navigate("employee_review")}>Fix and submit again</button>
              </div>}
            </section>}</DashboardPage>
          )}

          {activeScreen === "select" && (
            <CompanyStartPage
              companies={companies}
              selectedCompanyId={selectedCompanyId}
              financialYear={financialYear}
              token={liveToken}
              // Sample and pilot sessions have no role and may do everything.
              canRemove={!session.role || ["admin", "ca_partner"].includes(session.role)}
              onContinue={(companyId, fy, created) => {
                if (created) {
                  setCompanies((prev) =>
                    prev.some((c) => c.id === created.id) ? prev : [...prev, created],
                  );
                }
                setFields([]);
                setDocuments([]);
                setFacts([]);
                setSelectedCompanyId(companyId);
                setFinancialYear(fy);
                navigate("documents");
              }}
              onCompanyRemoved={(removedId) => {
                setCompanies((prev) => {
                  const remaining = prev.filter((c) => c.id !== removedId);
                  if (selectedCompanyId === removedId) {
                    setSelectedCompanyId(remaining[0]?.id ?? "");
                    setFields([]);
                    setDocuments([]);
                    setFacts([]);
                  }
                  return remaining;
                });
              }}
            />
          )}
          {activeScreen === "accounts" && <AccountsPage token={session.accessToken} email={session.name.trim().toLowerCase()} onWaiting={setRequests}/>}
          {activeScreen === "documents" && (
            <CompanyDocumentsPage
              companies={companies}
              selectedCompanyId={selectedCompanyId}
              financialYear={financialYear}
              onSelectCompany={selectCompany}
              documents={documents}
              onCreateCompany={handleCreateCompany}
              onUploadDocument={handleUploadDocument}
              onRemoveDocument={handleRemoveDocument}
              onTriggerExtraction={handleTriggerExtraction}
              onOpenInReview={(docId) => {
                setActiveDocumentId(docId);
                navigate("employee_review");
              }}
              onProceedToExtraction={() => navigate("employee_review")}
            >{yearPanel}</CompanyDocumentsPage>
          )}


          {activeScreen === "extraction" && (
            <ExtractionWorkspacePage
              filter={reviewFilter}
              onFilter={setReviewFilter}
              documents={documents.filter((d) => d.companyId === selectedCompanyId)}
              fields={fields}
              accessToken={liveToken??undefined}
              activeDocumentId={activeDocumentId}
              liveError={liveError}
              onSelectDocument={setActiveDocumentId}
              onApproveField={(id, candId) => {
                void handleApproveField(id, candId).catch(err => setLiveError(err.message));
              }}
              onCorrectField={(id, val) => {
                void handleCorrectField(id, val).catch(err => setLiveError(err.message));
              }}
              onRejectField={(id) => {
                void handleRejectField(id).catch(err => setLiveError(err.message));
              }}
              onPromoteToFact={(id) => {
                void handlePromoteToFact(id).catch(err => setLiveError(err.message));
              }}
            >{yearPanel}</ExtractionWorkspacePage>
          )}

          {activeScreen==="extraction" && liveToken && fields.length>0 && <Checks key={fields[0].filingId} fields={fields} token={liveToken}/>}
          {activeScreen==="master" && (liveToken && selectedCompanyId ? <Master key={selectedCompanyId} company={selectedCompanyId} token={liveToken} role={session.role ?? "ca_associate"} select={year=>{setFields([]);setFinancialYear(year);navigate("documents")}}/> : <p className="ledger muted p-8 text-center">Select or add a company under Select company.</p>)}
          {(activeScreen === "employee_review" || activeScreen === "submit") && (
            <EmployeeReviewPage
              key={`${selectedCompanyId}/${financialYear}`}
              onOpenDocuments={() => navigate("documents")}
              token={liveToken}
              company={companies.find((c) => c.id === selectedCompanyId) ?? null}
              financialYear={financialYear}
              documents={documents.filter((d) => d.companyId === selectedCompanyId)}
              onRefresh={() => {
                if (liveToken && selectedCompanyId) {
                  void refreshLiveCompanyData(liveToken, selectedCompanyId);
                }
              }}
            />
          )}
          {activeScreen === "coverage" && (
            <CoverageDashboard
              token={liveToken}
              companyId={selectedCompanyId}
              financialYear={financialYear}
            />
          )}
          {activeScreen === "facts" && (
            <CompanyFactsPage
              facts={companyFacts}
              liveError={liveError}
            />
          )}
        </PageTransition>
      </div>
    </div>
  );
}

