import {ImportAoc,type Identity} from "./pages/ImportAoc.js";
import {Checks} from "./pages/Checks.js";
import {Master} from "./pages/Master.js";
import { motion } from "motion/react";
import { Circle, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { useRef, useCallback, useEffect, useState } from "react";
import { attachmentStatus, formCatalog, getFormMapping, isFinancialYear, validateFormPayload } from "@mca-autopilot/schemas";
import {
  createCompany,
  fetchCompanyDocuments,
  fetchCompanyFacts,
  fetchExtractionReview,
  fetchJobStatus,
  fetchLiveCompanies,
  fetchPocToken,
  fetchOfficeToken,
  requestAccount,
  listPendingUsers,
  approvePendingUser,
  IS_OFFICE_MODE,
  fetchServerHealth,
  promoteFieldToFact,
  submitFieldReview,
  triggerDocumentExtraction,
  uploadCompanyDocument,
  removeCompanyDocument,
  type CreateCompanyInput,
} from "./api/client.js";
import { Sidebar } from "./components/layout/Sidebar.js";
import { Topbar } from "./components/layout/Topbar.js";
import {
  SYNTHETIC_ACTIVITY,
  SYNTHETIC_COMPANIES,
  SYNTHETIC_COMPANY_FACTS,
  SYNTHETIC_DOCUMENTS,
  SYNTHETIC_EXTRACTION_FIELDS,
} from "./data/syntheticDemo.js";
import { CompanyDocumentsPage } from "./pages/CompanyDocumentsPage.js";
import { CompanyFactsPage } from "./pages/CompanyFactsPage.js";
import { CompanyStartPage } from "./pages/CompanyStartPage.js";
import { CoverageDashboard } from "./pages/CoverageDashboard.js";
import { DashboardPage } from "./pages/DashboardPage.js";
import { CaReviewPage } from "./pages/CaReviewPage.js";
import { EmployeeReviewPage } from "./pages/EmployeeReviewPage.js";
import { ExtractionWorkspacePage } from "./pages/ExtractionWorkspacePage.js";
import type {
  ActivityLogEntry,
  AppScreen, ReviewFilter,
  CompanyRecord,
  DataMode,
  DocumentRecord,
  ExtractionFieldItem,
  VerifiedCompanyFact,
} from "./types/workspace.js";

function pilotSession(){
 const key=location.hash.match(/^#local=([a-f0-9]{64})$/)?.[1];
 if(key){
 history.replaceState(null,"",location.pathname);
 sessionStorage.setItem("mca-local",key);
 }
 return sessionStorage.getItem("mca-local")??"";
}
const DEMO_REVIEWER = "R. Kulkarni (CA Partner)";

export default function App() {
  const [authMode,setAuthMode] = useState<"login"|"signup">("login");
  const [firstName,setFirstName]=useState("");
  const [lastName,setLastName]=useState("");
  const [registrationNotice,setRegistrationNotice]=useState("");
  const [showPassword,setShowPassword] = useState(false);
  const pilot = import.meta.env.VITE_PILOT==="true";
  const authPreview = !IS_OFFICE_MODE && new URLSearchParams(window.location.search).get("auth") === "preview";
  const [light,setLight] = useState(()=>{
    try { return localStorage.getItem("mca-theme") !== "dark"; }
    catch { return true; }
  });
  function toggleLight() {
    setLight(!light);
    try { localStorage.setItem("mca-theme", light ? "dark" : "light"); }
    catch { /* Session-only theme when browser storage is disabled. */ }
  }
  const [officeSession, setOfficeSession] = useState<{ accessToken: string; role: string } | null>(()=>pilot ? {accessToken:pilotSession(),role:"ca_partner"} : null);
  const [approvalOpen,setApprovalOpen]=useState(false);
  const [pendingUsers,setPendingUsers]=useState<{id:string;email:string;fullName:string}[]>([]);
  const [approvalError,setApprovalError]=useState("");
  const [approvalBusy,setApprovalBusy]=useState(false);
  async function loadPending(){
    setApprovalBusy(true);setApprovalError("");
    try{setPendingUsers(await listPendingUsers(officeSession!.accessToken));}
    catch(e){setApprovalError(e instanceof Error?e.message:"Unable to load accounts.");}
    finally{setApprovalBusy(false);}
  }
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [reviewFilter,setReviewFilter] = useState<ReviewFilter>("all");
  const [activeScreen, setActiveScreen] = useState<AppScreen>(pilot ? "documents" : "select");
  const [dataMode, setDataMode] = useState<DataMode>("live");
  const [liveApiConnected, setLiveApiConnected] = useState(false);
  const [liveToken, setLiveToken] = useState<string | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>("");
  const [targetForm,setTargetForm] = useState("AOC-4");
  const [financialYear,setFinancialYear] = useState(import.meta.env.VITE_PILOT==="true"?"2025-26":"");
  const profile = getFormMapping(targetForm);
  const activeTarget = useRef({company:"",form:"",year:""});
  activeTarget.current = {company:selectedCompanyId,form:targetForm,year:financialYear};
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [fields, setFields] = useState<ExtractionFieldItem[]>([]);
  const approvedAnswers = Object.fromEntries(fields.filter(field=>
    field.validationStatus==="valid" && ["approved","edited"].includes(field.reviewStatus)
  ).map(field=>[field.fieldKey,field.verifiedValue ?? undefined]));
  const [facts, setFacts] = useState<VerifiedCompanyFact[]>([]);
  const [activity, setActivity] = useState<ActivityLogEntry[]>([]);
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(null);

  const refreshLiveCompanyData = useCallback(
    async (token: string, companyId: string) => {
      if (!companyId) return;
      const {form,year} = activeTarget.current;
      const [docs, review, companyFacts] = await Promise.all([
        isFinancialYear(year) ? fetchCompanyDocuments(token, companyId, year) : Promise.resolve([]),
        isFinancialYear(year) ? fetchExtractionReview(token, companyId, form, year) : Promise.resolve({fields:[]}),
        fetchCompanyFacts(token, companyId),
      ]);
      if (year !== activeTarget.current.year || form !== activeTarget.current.form || companyId !== activeTarget.current.company) return;
      setDocuments(docs);
      setFields(review.fields);
      setFacts(companyFacts);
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
    if (dataMode === "demo") {
      setLiveError(null);
      setCompanies(SYNTHETIC_COMPANIES);
      setSelectedCompanyId(SYNTHETIC_COMPANIES[0].id);
      setDocuments(SYNTHETIC_DOCUMENTS);
      setFields(SYNTHETIC_EXTRACTION_FIELDS);
      setFacts(SYNTHETIC_COMPANY_FACTS);
      setActivity(SYNTHETIC_ACTIVITY);
      setActiveDocumentId(SYNTHETIC_DOCUMENTS[0].id);
      return;
    }

    if (IS_OFFICE_MODE && !officeSession) {
      setLiveApiConnected(false); setLiveToken(null); setCompanies([]); setDocuments([]); setFields([]); setFacts([]); setActivity([]); setSelectedCompanyId("");
      return;
    }
    let cancelled = false;
    async function connectLive() {
      setLiveError(null);
      try {
        await fetchServerHealth();
        const token = IS_OFFICE_MODE ? officeSession!.accessToken : await fetchPocToken();
        const liveCompanies = await fetchLiveCompanies(token);
        if (!cancelled) {
          setLiveApiConnected(true);
          setLiveToken(token);
          setCompanies(liveCompanies);
          setActivity([]);
          if (liveCompanies.length > 0) {
            const firstId = liveCompanies[0].id;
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
  }, [dataMode, refreshLiveCompanyData, officeSession]);

  useEffect(() => {
    if (dataMode !== "live" || !liveToken || !selectedCompanyId) return;
    void refreshLiveCompanyData(liveToken, selectedCompanyId).catch((err) => {
      setLiveError(err instanceof Error ? err.message : "Failed to load company data.");
    });
  }, [dataMode, liveToken, selectedCompanyId, targetForm, financialYear, refreshLiveCompanyData]);

  function pushActivity(entry: Omit<ActivityLogEntry, "id" | "timestamp">) {
    setActivity((prev) => [
      {
        ...entry,
        id: `act-${Date.now()}`,
        timestamp: new Date().toISOString(),
      },
      ...prev,
    ]);
  }

  async function handleCreateCompany(payload: CreateCompanyInput) {
    setLiveError(null);
    setStatusNotice(null);

    if (dataMode === "live") {
      if (!liveToken) {
        throw new Error("Live backend is not connected.");
      }
      const created = await createCompany(liveToken, payload);
      const updatedList = await fetchLiveCompanies(liveToken);
      setCompanies(updatedList);
      setSelectedCompanyId(created.id);
      await refreshLiveCompanyData(liveToken, created.id);
      setStatusNotice(`Registered client company "${created.name}" (${created.cin}).`);
      return;
    }

    const demoCreated: CompanyRecord = {
      id: `demo-comp-${Date.now()}`,
      name: payload.name,
      cin: payload.cin,
      pan: payload.pan,
      companyType: payload.companyType,
      archivedAt: null,
    };
    setCompanies((prev) => [demoCreated, ...prev]);
    setSelectedCompanyId(demoCreated.id);
    setStatusNotice(`Demo Mode: Added "${demoCreated.name}" (${demoCreated.cin}).`);
  }

  async function handleRemoveDocument(id: string) {
    if (dataMode === "live") {
      if (!liveToken) throw new Error("Sign in to remove a file.");
      await removeCompanyDocument(liveToken,selectedCompanyId,id);
    }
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
    if (dataMode==="live" && liveToken) {
      await refreshLiveCompanyData(liveToken,selectedCompanyId)
        .catch(()=>setLiveError("Document removed. Refresh to update the review list."));
    }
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
    await handleUploadDocument(file,"previous_roc_filing",company.id,data.year);
    if(activeTarget.current.company===company.id&&activeTarget.current.year===data.year)navigate("extraction");
  }
  async function handleUploadDocument(file: File, docType: string, companyId=selectedCompanyId,year=financialYear) {
    if (dataMode === "live") {
      if (!liveToken || !companyId) return;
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

        // Poll real ProcessingJob until completed or failed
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
        setLiveError(err instanceof Error ? err.message : "Upload failed.");
        throw err;
      }
      return;
    }

    const ext = (file.name.split(".").pop()?.toLowerCase() ?? "pdf") as DocumentRecord["fileType"];
    const objectUrl = URL.createObjectURL(file);
    const newDoc: DocumentRecord = {
      id: `doc-${Date.now()}`,
      companyId: selectedCompanyId,
      filename: file.name,
      fileType: ["pdf", "jpg", "png", "docx", "xlsx", "csv"].includes(ext) ? ext : "pdf",
      docType,
      fileSizeBytes: file.size,
      pageCount: 1,
      scanStatus: "clean",
      processingStatus: "uploaded",
      uploadedAt: new Date().toISOString(),
      uploadedBy: DEMO_REVIEWER,
      objectUrl,
      pages: [
        {
          pageNumber: 1,
          heading: `UPLOADED DOCUMENT PREVIEW — ${file.name}`,
          lines: [
            `File: ${file.name} (${file.size} bytes)`,
            `Assigned Category: ${docType.replaceAll("_", " ")}`,
            "Click 'Extract' in Company Documents to run Demo OCR/AI extraction.",
          ],
          highlights: {},
        },
      ],
    };

    setDocuments((prev) => [newDoc, ...prev]);
    setActiveDocumentId(newDoc.id);
    pushActivity({
      actor: DEMO_REVIEWER,
      action: `Uploaded ${file.name} (${docType})`,
      target: companies.find((c) => c.id === selectedCompanyId)?.name ?? selectedCompanyId,
      status: "info",
    });
  }

  async function handleTriggerExtraction(documentId: string) {
    if (dataMode === "live") {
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
      return;
    }
    setDocuments((prev) =>
      prev.map((d) =>
        d.id === documentId ? { ...d, processingStatus: "awaiting_review" } : d,
      ),
    );
    const doc = documents.find((d) => d.id === documentId);
    pushActivity({
      actor: "Demo Extraction Pipeline",
      action: `Extracted candidate fields for ${doc?.filename ?? documentId} (awaiting CA review)`,
      target: companies.find((c) => c.id === selectedCompanyId)?.name ?? selectedCompanyId,
      status: "info",
    });
  }

  async function handleApproveField(fieldId: string, candidateId?: string) {
    if (dataMode === "live") {
      if (!liveToken) return;
      const field = fields.find((f) => f.id === fieldId);
      if (!field) return;
      await submitFieldReview(liveToken, field.filingId, field.fieldKey, {
        action: "select",
        candidateId,
      });
      await refreshLiveCompanyData(liveToken, selectedCompanyId);
      return;
    }

    const now = new Date().toISOString();
    setFields((prev) =>
      prev.map((f) => {
        if (f.id !== fieldId) return f;
        const chosen = candidateId
          ? f.candidates.find((c) => c.id === candidateId)
          : f.candidates[0];
        const nextVal = chosen?.extractedValue ?? f.verifiedValue ?? f.extractedValue;
        const validation = validateFormPayload("DIR-12", { [f.fieldKey]: nextVal });
        const fieldIssue = validation.issues.find((i) => i.fieldKey === f.fieldKey);

        return {
          ...f,
          verifiedValue: nextVal,
          sourceDocumentId: chosen?.documentId ?? f.sourceDocumentId,
          sourceDocumentName: chosen?.documentName ?? f.sourceDocumentName,
          pageNumber: chosen?.pageNumber ?? f.pageNumber,
          evidenceSnippet: chosen?.evidenceSnippet ?? f.evidenceSnippet,
          validationStatus: fieldIssue ? fieldIssue.status : "valid",
          validationMessage: fieldIssue ? fieldIssue.message : null,
          reviewStatus: "approved",
          reviewedBy: DEMO_REVIEWER,
          reviewedAt: now,
          candidates: f.candidates.map((c) => ({
            ...c,
            status: chosen && c.id === chosen.id ? "selected" : "superseded",
          })),
        };
      }),
    );
    pushActivity({
      actor: DEMO_REVIEWER,
      action: `Approved field ${fieldId}`,
      target: "DIR-12 Extraction Review",
      status: "success",
    });
  }

  async function handleCorrectField(fieldId: string, correctedValue: string) {
    if (dataMode === "live") {
      if (!liveToken) return;
      const field = fields.find((f) => f.id === fieldId);
      if (!field) return;
      await submitFieldReview(liveToken, field.filingId, field.fieldKey, {
        action: "correct",
        correctedValue,
      });
      await refreshLiveCompanyData(liveToken, selectedCompanyId);
      return;
    }

    const now = new Date().toISOString();
    setFields((prev) =>
      prev.map((f) => {
        if (f.id !== fieldId) return f;
        const validation = validateFormPayload("DIR-12", { [f.fieldKey]: correctedValue });
        const fieldIssue = validation.issues.find((i) => i.fieldKey === f.fieldKey);
        return {
          ...f,
          verifiedValue: correctedValue,
          validationStatus: fieldIssue ? fieldIssue.status : "valid",
          validationMessage: fieldIssue ? fieldIssue.message : null,
          reviewStatus: "edited",
          reviewedBy: DEMO_REVIEWER,
          reviewedAt: now,
          candidates: f.candidates.map((c) => ({ ...c, status: "superseded" })),
        };
      }),
    );
    pushActivity({
      actor: DEMO_REVIEWER,
      action: `Manually corrected field ${fieldId}`,
      target: "DIR-12 Extraction Review",
      status: "info",
    });
  }

  async function handleRejectField(fieldId: string) {
    if (dataMode === "live") {
      if (!liveToken) return;
      const field = fields.find((f) => f.id === fieldId);
      if (!field) return;
      await submitFieldReview(liveToken, field.filingId, field.fieldKey, {
        action: "reject",
      });
      await refreshLiveCompanyData(liveToken, selectedCompanyId);
      return;
    }

    const now = new Date().toISOString();
    setFields((prev) =>
      prev.map((f) =>
        f.id === fieldId
          ? {
              ...f,
              verifiedValue: null,
              reviewStatus: "rejected",
              reviewedBy: DEMO_REVIEWER,
              reviewedAt: now,
            }
          : f,
      ),
    );
    pushActivity({
      actor: DEMO_REVIEWER,
      action: `Rejected extraction candidate for ${fieldId}`,
      target: "DIR-12 Extraction Review",
      status: "warning",
    });
  }

  async function handlePromoteToFact(fieldId: string) {
    const field = fields.find((f) => f.id === fieldId);
    if (!field || !field.verifiedValue) return;
    if (field.reviewStatus !== "approved" && field.reviewStatus !== "edited") return;

    if (dataMode === "live") {
      if (!liveToken) return;
      await promoteFieldToFact(liveToken, field.filingId, field.fieldKey);
      await refreshLiveCompanyData(liveToken, selectedCompanyId);
      return;
    }

    const now = new Date().toISOString();
    setFacts((prev) => {
      const existing = prev.find(
        (fact) => fact.companyId === selectedCompanyId && fact.factKey === field.fieldKey,
      );
      if (!existing) {
        return [
          {
            id: `fact-${Date.now()}`,
            companyId: selectedCompanyId,
            factKey: field.fieldKey,
            fieldLabel: field.fieldLabel,
            approvedValue: field.verifiedValue!,
            financialYear: "2026-27",
            version: 1,
            sourceDocumentName: field.sourceDocumentName ?? "Manual Verification",
            sourcePage: field.pageNumber,
            reviewedBy: DEMO_REVIEWER,
            verifiedAt: now,
            history: [
              {
                version: 1,
                approvedValue: field.verifiedValue!,
                sourceDocumentName: field.sourceDocumentName ?? "Manual Verification",
                sourcePage: field.pageNumber,
                reviewedBy: DEMO_REVIEWER,
                verifiedAt: now,
                isCurrent: true,
              },
            ],
          },
          ...prev,
        ];
      }

      const nextVersion = existing.version + 1;
      return prev.map((fact) =>
        fact.id === existing.id
          ? {
              ...fact,
              approvedValue: field.verifiedValue!,
              version: nextVersion,
              sourceDocumentName: field.sourceDocumentName ?? fact.sourceDocumentName,
              sourcePage: field.pageNumber,
              reviewedBy: DEMO_REVIEWER,
              verifiedAt: now,
              history: [
                {
                  version: nextVersion,
                  approvedValue: field.verifiedValue!,
                  sourceDocumentName: field.sourceDocumentName ?? fact.sourceDocumentName,
                  sourcePage: field.pageNumber,
                  reviewedBy: DEMO_REVIEWER,
                  verifiedAt: now,
                  isCurrent: true,
                },
                ...fact.history.map((h) => ({ ...h, isCurrent: false })),
              ],
            }
          : fact,
      );
    });

    pushActivity({
      actor: DEMO_REVIEWER,
      action: `Saved ${field.fieldLabel} to Verified Company Facts`,
      target: companies.find((c) => c.id === selectedCompanyId)?.name ?? selectedCompanyId,
      status: "success",
    });
  }

  function navigate(screen:AppScreen, filter:ReviewFilter="all") {
    setReviewFilter(filter);
    setActiveScreen(screen);
  }

  const companyFacts = facts.filter((f) => f.companyId === selectedCompanyId);
  const conflictCount = fields.filter((f) => f.validationStatus === "conflict").length;
  const awaitingReviewCount = fields.filter(f => f.reviewStatus==="pending" && (f.candidates.length || f.validationStatus==="conflict")).length;

  if(pilot && (!officeSession?.accessToken || (!liveToken && liveError)))return <main className="p-10"><h1 className="text-2xl">MCA Autopilot</h1><p>Open the private launcher in the project folder to access your local companies and documents.</p><code>.mca-pilot/Open MCA.html</code>{liveError&&<p>{liveError}</p>}</main>;
  if ((IS_OFFICE_MODE && !officeSession) || authPreview) return (
    <main className="aurora-auth flex min-h-screen w-full selection:bg-white/30 p-2 transition-all duration-500 lg:h-screen lg:overflow-hidden lg:p-4">
      <section className="relative hidden lg:flex w-[52%] flex-col items-center justify-end pb-32 px-12 rounded-3xl overflow-hidden shadow-2xl h-full">
        <video className="absolute inset-0 w-full h-full object-cover" autoPlay muted loop playsInline>
          <source src="https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260506_081238_406ed0e3-5d83-436e-a512-0bbff7ec5b95.mp4" type="video/mp4"/>
        </video>
        <motion.div className="relative z-10 w-full max-w-xs space-y-8 text-white" initial="hidden" animate="visible" variants={{hidden:{opacity:0},visible:{opacity:1,transition:{staggerChildren:.15,delayChildren:.2}}}}>
          {[
            <div className="flex items-center gap-2"><Circle className="fill-white text-white" size={20}/><span className="text-xl font-semibold tracking-tight">WhiteMatrix</span></div>,
            <div><h1 className="text-4xl font-medium tracking-tight">MCA Autopilot</h1><p className="mt-3 text-white/60 text-sm leading-relaxed">Your intelligent ROC filing workspace.</p></div>,
            <div className="space-y-3"><StepItem number={1} text="Register your account" active/><StepItem number={2} text="Configure your firm"/><StepItem number={3} text="Activate your workspace"/></div>
          ].map((child,i)=><motion.div key={i} variants={{hidden:{opacity:0,y:10},visible:{opacity:1,y:0,transition:{duration:.5}}}}>{child}</motion.div>)}
        </motion.div>
      </section>
      <section className="flex-1 flex flex-col items-center justify-center py-12 lg:py-6 px-4 sm:px-12 lg:px-16 xl:px-24 overflow-y-auto lg:overflow-hidden">
        <motion.div key={authMode} initial={{opacity:0}} animate={{opacity:1}} transition={{duration:.8,ease:"easeOut"}} className="w-full max-w-xl space-y-6">
          <div className="flex items-center gap-2 text-sm text-[#ffffff]"><ShieldCheck size={18}/> WHITEMATRIX · MCA AUTOPILOT</div>
          <div><h2 className="text-3xl font-medium tracking-tight">{authMode==="signup"?"Create New Profile":"Welcome back"}</h2><p className="mt-2 text-white/40 text-sm">{authMode==="signup"?"Set up your CA firm workspace.":"Sign in to your office filing workspace."}</p></div>
          {authPreview && <p className="text-xs text-[#ffffff]">Design preview · no account will be created.</p>}
          <form className="space-y-4" onSubmit={async e=>{
            e.preventDefault(); setLoginError("");
            if(authPreview){setLoginError("Preview only. No account changes made.");return;}
            setLoginBusy(true);
            try{if(authMode==="signup"){setRegistrationNotice(await requestAccount(firstName+" "+lastName,loginEmail,loginPassword));setAuthMode("login");}else{setOfficeSession(await fetchOfficeToken(loginEmail,loginPassword));setLoginPassword("");}}
            catch(error){setLoginError(error instanceof Error?error.message:"Unable to sign in.");}
            finally{setLoginPassword("");setLoginBusy(false);}
          }}>
            {authMode==="signup" && <div className="grid grid-cols-2 gap-4"><InputGroup label="First name" placeholder="First name" type="text" value={firstName} onChange={setFirstName}/><InputGroup label="Last name" placeholder="Last name" type="text" value={lastName} onChange={setLastName}/></div>}
            <InputGroup label="Work email" placeholder="name@firm.com" type="email" value={loginEmail} onChange={setLoginEmail}/>
            <div className="relative"><InputGroup label="Password" placeholder="Enter password" type={showPassword?"text":"password"} value={loginPassword} onChange={setLoginPassword} minLength={authMode==="signup"?12:undefined}/><button type="button" aria-label={showPassword?"Hide password":"Show password"} className="absolute right-4 top-9 text-white/50" onClick={()=>setShowPassword(v=>!v)}>{showPassword?<EyeOff size={18}/>:<Eye size={18}/>}</button></div>
            {authMode==="signup" && <p className="text-xs text-white/40">Requires at least 12 characters. Your firm administrator must approve access.</p>}
            {registrationNotice && <p role="status" className="text-sm text-[#ffffff]">{registrationNotice}</p>}
            {loginError && <p role="alert" className="text-sm text-white">{loginError}</p>}
            <button disabled={loginBusy} className="w-full h-14 bg-[#ffffff] text-[#111111] font-semibold rounded-xl hover:bg-[#e5e5e5] active:scale-[0.98] mt-4 disabled:opacity-50">{loginBusy?"Signing in…":authMode==="signup"?"Create Account":"Sign in"}</button>
          </form>
          <p className="text-center text-sm text-white/40">{authMode==="signup"?"Member of the team?":"New to MCA Autopilot?"} <button className="text-[#ffffff] font-medium" onClick={()=>{setAuthMode(authMode==="signup"?"login":"signup");setLoginError("");setLoginPassword("");}}>{authMode==="signup"?"Log in":"Create account"}</button></p>
          {authPreview && <a href="/" className="block text-center text-xs text-white/50">Return to local dashboard</a>}
        </motion.div>
      </section>
    </main>
  );

  return (
    <div data-theme={light?"light":"dark"} className="workspace flex h-dvh overflow-hidden bg-[#101315] text-slate-100">
      {officeSession?.role==="admin" && <div className="fixed bottom-5 right-5 z-50">
        <button className="rounded-xl bg-white text-black px-4 py-3 shadow-lg font-medium" onClick={()=>{setApprovalOpen(true);void loadPending();}}>Account approvals</button>
        {approvalOpen && <section role="dialog" aria-label="Account approvals" className="absolute bottom-14 right-0 w-[min(90vw,440px)] max-h-[70vh] overflow-auto rounded-2xl border border-white/15 bg-[#181818] text-white p-5 shadow-2xl space-y-4">
          <div className="flex justify-between items-center"><h2 className="text-lg font-semibold">Pending accounts</h2><button onClick={()=>setApprovalOpen(false)}>Close</button></div>
          <p className="text-sm text-white/60">Verify identity and membership in this firm before granting access.</p>
          {approvalError && <p role="alert">{approvalError}</p>}
          {approvalBusy?<p>Loading…</p>:pendingUsers.length===0?<p>No pending accounts.</p>:pendingUsers.map(u=><div key={u.id} className="border-t border-white/10 pt-3 space-y-2"><p>{u.fullName}</p><p className="text-sm text-white/60 break-all">{u.email}</p><button className="rounded-lg bg-white text-black px-3 py-2" onClick={async()=>{if(!window.confirm("Have you independently verified this person's identity and membership in this firm?"))return;setApprovalBusy(true);try{await approvePendingUser(officeSession.accessToken,u.id);await loadPending();}catch(e){setApprovalError(e instanceof Error?e.message:"Approval failed.");setApprovalBusy(false);}}}>Verify and approve</button></div>)}
        </section>}
      </div>}
      <Sidebar
        activeScreen={activeScreen}
        onNavigate={navigate}
        awaitingReviewCount={awaitingReviewCount}
      />

      <div className="flex flex-1 flex-col min-w-0 min-h-0">
        <Topbar
          light={light}
          toggleLight={toggleLight}
          conflicts={conflictCount}
          pending={awaitingReviewCount}
          openReview={()=>navigate("extraction")}
          filing={targetForm}
          changeFiling={form=>{setFields([]);setFinancialYear("");setTargetForm(form)}}
          companies={companies}
          selectedCompanyId={selectedCompanyId}
          onSelectCompany={id=>{if(id!==selectedCompanyId){setFields([]);setDocuments([]);setFacts([]);setSelectedCompanyId(id)}}}
          dataMode={dataMode}
          onToggleDataMode={mode => { if (!IS_OFFICE_MODE) setDataMode(mode); }}
          officeRole={IS_OFFICE_MODE ? officeSession?.role : undefined}
          onSignOut={IS_OFFICE_MODE && !pilot ? () => { setApprovalOpen(false); setPendingUsers([]); setOfficeSession(null); setLiveToken(null); setLiveApiConnected(false); setLoginError(""); setStatusNotice(null); } : undefined}
          liveApiConnected={liveApiConnected}
        />

        <main key={activeScreen} className="work-area flex-1 overflow-y-auto">
          {pilot&&<div className="mb-4 flex gap-3 flex-wrap items-center">
            <button className="quiet" onClick={()=>navigate("documents")}>Companies &amp; documents</button>
            <button className="quiet" onClick={()=>navigate("master")}>Company profile</button>
            <button className="quiet" onClick={()=>navigate("extraction")}>Review fields</button>
            <span className="muted ml-auto">Local workspace</span>
          </div>}
          {pilot&&liveToken&&activeScreen==="documents"&&<ImportAoc token={liveToken} companies={companies} save={importForm}/>}
          {dataMode === "live" && liveError && (
            <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
              <strong>Live API Error:</strong> {liveError}
            </div>
          )}
          {statusNotice && (
            <div className="mb-4 flex items-center justify-between rounded-xl border border-teal-500/30 bg-teal-500/10 px-4 py-2.5 text-xs font-medium text-teal-200">
              <span>{statusNotice}</span>
              <button
                type="button"
                onClick={() => setStatusNotice(null)}
                className="text-teal-300 hover:text-white"
              >
                Dismiss
              </button>
            </div>
          )}

          {activeScreen === "dashboard" && (
            <DashboardPage
              documents={documents.filter(d=>d.companyId===selectedCompanyId)}
              fields={fields.filter(f=>dataMode==="demo"||f.candidates.length||f.verifiedValue)}
              activity={activity}
              filing={dataMode==="demo"?"DIR-12":targetForm}
              onReview={id=>{setActiveDocumentId(id);navigate("extraction")}}
              onNavigate={navigate}
            />
          )}

          {dataMode === "live" && profile.financialYearRequired && ["documents","extraction"].includes(activeScreen) && (
            <section className="ledger p-4 mb-4">
              <label className="block text-sm">Financial year
                <input className="ml-3 rounded border border-white/20 px-2 py-1" placeholder="2025-26"
                  value={financialYear} onChange={event=>{
                    setFields([]);
                    setDocuments([]);setFinancialYear(event.target.value.trim());
                  }} />
              </label>
              {!financialYear && <p className="muted">Choose a year to view its documents and review.</p>}
              <details className="mt-3">
                <summary>Documents and filing steps</summary>
                <ul className="mt-2 list-disc pl-5">{profile.requiredDocuments.map(doc=>
                  <li key={doc.docType}>{doc.label} · {attachmentStatus(doc,approvedAnswers)}{doc.conditionNote ? " · "+doc.conditionNote : ""}</li>)}</ul>
                {profile.manualSteps?.map(step=><p key={step} className="muted">{step}</p>)}
                {!!profile.linkedForms?.length && <div className="mt-3">
                  <h3>Linked filings</h3>
                  {profile.linkedForms.map(link=>{
                    const condition = link.when;
                    const approved = condition && approvedAnswers[condition.field];
                    const status = link.note ?? (condition ? !approved ? "Check applicability" :
                      approved === condition.equals ? "Required by reviewed answer" : "Reviewed answer does not trigger this link" : "Required");
                    return <p key={link.formType}>{link.formType} · {status}</p>;
                  })}
                </div>}
                {profile.sources?.map((source,index)=><a className="mt-3 mr-4 inline-block text-teal-300"
                  key={source} href={source} target="_blank" rel="noreferrer">{index===0?"MCA instructions":"MCA filing FAQ"}</a>)}
              </details>
            </section>
          )}
          {!IS_OFFICE_MODE && activeScreen === "dashboard" && <details className="ledger directory p-5 mt-5">
            <summary>MCA and LLP form directory</summary>
            {(["company","llp"] as const).map(entity=><section key={entity} className="mt-4">
              <h2>{entity==="company"?"Company forms":"LLP forms"}</h2>
              <ul className="mt-2 grid gap-2 sm:grid-cols-2 md:grid-cols-3">
                {formCatalog.filter(entry=>entry.entity===entity).map(entry=><li key={entry.formType}>
                  <a href={entry.source} target="_blank" rel="noreferrer" className="text-teal-300">{entry.formType}</a>
                  {entry.guidance && <p className="muted">{entry.guidance}</p>}
                  {entry.workflow==="xbrl" && <span className="muted"> · Use MCA XBRL utility</span>}
                </li>)}
              </ul>
            </section>)}
          </details>}
          {activeScreen === "select" && (
            <CompanyStartPage
              companies={companies}
              selectedCompanyId={selectedCompanyId}
              financialYear={financialYear}
              token={liveToken}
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
          {activeScreen === "documents" && (
            <CompanyDocumentsPage
              companies={companies}
              selectedCompanyId={selectedCompanyId}
              financialYear={financialYear}
              onSelectCompany={id=>{if(id!==selectedCompanyId){setFields([]);setDocuments([]);setFacts([]);setSelectedCompanyId(id)}}}
              documents={documents}
              dataMode={dataMode}
              onCreateCompany={handleCreateCompany}
              onUploadDocument={handleUploadDocument}
              onRemoveDocument={officeSession?.role==="reviewer" ? undefined : handleRemoveDocument}
              onTriggerExtraction={handleTriggerExtraction}
              onOpenInReview={(docId) => {
                setActiveDocumentId(docId);
                navigate("extraction");
              }}
              onProceedToExtraction={() => navigate("extraction")}
            />
          )}


          {activeScreen === "extraction" && (
            <ExtractionWorkspacePage
              filter={reviewFilter}
              onFilter={setReviewFilter}
              documents={documents.filter((d) => d.companyId === selectedCompanyId)}
              fields={fields}
              accessToken={liveToken??undefined}
              activeDocumentId={activeDocumentId}
              dataMode={dataMode}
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
            />
          )}

          {activeScreen==="extraction" && liveToken && fields.length>0 && <Checks refresh={()=>refreshLiveCompanyData(liveToken,selectedCompanyId)} key={fields[0].filingId} fields={fields} token={liveToken} partner={officeSession?.role==="ca_partner"}/>}
          {activeScreen==="master" && (liveToken && selectedCompanyId && officeSession ? <Master key={selectedCompanyId} company={selectedCompanyId} token={liveToken} role={officeSession.role} select={year=>{setFields([]);setFinancialYear(year);navigate("documents")}}/> : <p>Select or add a company under Upload documents.</p>)}
          {activeScreen === "employee_review" && (
            <EmployeeReviewPage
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
          {activeScreen === "ca_review" && (
            <CaReviewPage
              token={liveToken}
              userRole={officeSession?.role ?? "employee"}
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
              dataMode={dataMode}
              liveError={liveError}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export { App };
function StepItem({number,text,active=false}:{number:number;text:string;active?:boolean}){
  return <div className={"flex items-center gap-3 rounded-xl p-3 text-sm "+(active?"bg-[#ffffff] text-[#111111] border border-[#ffffff]":"bg-[#1a1a1a] text-white")}><span className={"grid place-items-center rounded-full w-7 h-7 "+(active?"bg-[#111111] text-white":"bg-white/10 text-white/40")}>{number}</span>{text}</div>;
}
function InputGroup({label,placeholder,type,value,onChange,minLength}:{label:string;placeholder:string;type:string;value?:string;onChange?:(v:string)=>void;minLength?:number}){
  return <label className="block space-y-2"><span className="text-sm font-medium text-white">{label}</span><input required type={type} placeholder={placeholder} value={value} onChange={e=>onChange?.(e.target.value)} minLength={minLength} className="block w-full bg-[#1a1a1a] border-none rounded-xl h-11 px-4 pr-10 text-white placeholder:text-white/20 focus:ring-2 focus:ring-[#ffffff]/40 outline-none"/></label>;
}
