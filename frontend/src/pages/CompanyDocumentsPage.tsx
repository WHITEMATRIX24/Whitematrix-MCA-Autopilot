import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { Trash2, FileText, Plus, ArrowRight, UploadCloud, LoaderCircle, FileSpreadsheet, CircleAlert, CircleCheck, CircleDashed } from "lucide-react";
import type { CreateCompanyInput } from "../api/client.js";
import { AddCompanyModal } from "../components/companies/AddCompanyModal.js";
import type {
  CompanyRecord,
  DocumentRecord,
} from "../types/workspace.js";
import { StatusBadge } from "../components/ui/StatusBadge.js";

interface CompanyDocumentsPageProps {
  companies: CompanyRecord[];
  selectedCompanyId: string;
  financialYear?: string;
  onSelectCompany: (companyId: string) => void;
  documents: DocumentRecord[];
  onCreateCompany: (payload: CreateCompanyInput) => Promise<void>;
  /** Resolves once the server has the file; `read` then follows it until it has been read. */
  onUploadDocument: (file: File, docType: string) => Promise<{ read: () => Promise<void> }>;
  onTriggerExtraction: (documentId: string) => void;
  onRemoveDocument?: (id:string)=>Promise<void>;
  onOpenInReview: (documentId: string) => void;
  onProceedToExtraction?: () => void;
  children?: ReactNode;
}

const GUIDE_CATEGORIES: Array<{
  key: string;
  label: string;
  required: boolean;
  matchLabels: string[];
}> = [
  { key: "financial_statement", label: "Financial statements", required: true, matchLabels: ["financial_statement"] },
  { key: "trial_balance_schedule", label: "Excel trial balance & schedules", required: false, matchLabels: ["trial_balance_schedule"] },
  { key: "auditor_report", label: "Auditor's report", required: true, matchLabels: ["auditor_report"] },
  { key: "board_report", label: "Board's report", required: true, matchLabels: ["board_report"] },
  { key: "previous_roc_filing", label: "Previous AOC-4 (if available)", required: false, matchLabels: ["previous_roc_filing", "signed_reference"] },
  { key: "supporting", label: "Additional supporting documents", required: false, matchLabels: ["agm_notice", "board_resolution", "director_appointment", "shareholding_pattern"] },
];

const ACCEPTED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png", ".docx", ".xlsx", ".csv"];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function CompanyDocumentsPage({
  companies,
  selectedCompanyId,
  financialYear,
  documents,
  onCreateCompany,
  onUploadDocument,
  onTriggerExtraction,
  onRemoveDocument,
  onOpenInReview,
  onProceedToExtraction,
  children,
}: CompanyDocumentsPageProps) {

  const dialog = useRef<HTMLDialogElement>(null);
  const [removing,setRemoving] = useState<DocumentRecord | null>(null);
  const [busy,setBusy] = useState(false);
  const [removeError,setRemoveError] = useState("");
  async function confirmRemoval() {
    if (!removing || !onRemoveDocument || busy || removing.companyId !== selectedCompanyId) return;
    setBusy(true);
    try {
      await onRemoveDocument(removing.id);
      dialog.current?.close();
    } catch (err) {
      setRemoveError(err instanceof Error ? err.message : "Could not remove document.");
    } finally { setBusy(false); }
  }
  const [docType, setDocType] = useState("unclassified");
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  const selectedCompany = companies.find((c) => c.id === selectedCompanyId);
  const companyDocs = documents.filter((d) => d.companyId === selectedCompanyId);

  const [queueNote,setQueueNote] = useState("");
  async function handleFiles(files: FileList | null) {
    if (!files?.length || queueNote) return;
    const batch = Array.from(files);
    setUploadError(null);
    const invalid = batch.filter(file => !ACCEPTED_EXTENSIONS.includes("." + file.name.split(".").pop()?.toLowerCase()));
    if (invalid.length) {
      setUploadError("Unsupported files. Remove " + invalid.map(f=>f.name).join(", ") + " and retry.");
      return;
    }
    const failures:string[] = [];
    const failed = (file: File, err: unknown) => failures.push(file.name + " — " + (err instanceof Error ? err.message : "Upload failed"));
    const sent: Array<{ file: File; read: () => Promise<void> }> = [];
    for (const [index,file] of batch.entries()) {
      setQueueNote(`Uploading ${index+1} of ${batch.length} · ${file.name}. Keep this page open.`);
      try { sent.push({ file, ...(await onUploadDocument(file, docType)) }); } catch (err) { failed(file, err); }
    }
    for (const [index,{file,read}] of sent.entries()) {
      setQueueNote(`Reading ${index+1} of ${sent.length} · ${file.name}. You can leave this page.`);
      try { await read(); } catch (err) { failed(file, err); }
    }
    setQueueNote("");
    setUploadError(failures.length ? failures.join(" · ") : null);
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    handleFiles(e.dataTransfer.files);
  }

  return <div className="desk">
    <div className="heading">
      <div>
        <h1>Upload documents</h1>
        <p className="muted">{financialYear ? `Step 2 of the FY ${financialYear} filing.` : "Step 2 of the filing."} Add the papers the figures come from.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className="quiet" onClick={()=>setIsAddModalOpen(true)}><Plus size={15}/> Add company</button>
        {onProceedToExtraction && companyDocs.length > 0 && (
          <button className="action" onClick={onProceedToExtraction}>
            Extract & map data <ArrowRight size={15}/>
          </button>
        )}
      </div>
    </div>
    <dialog ref={dialog} className="remove-dialog" aria-labelledby="remove-title"
      onCancel={e=>{if(busy)e.preventDefault()}} onClose={()=>setRemoving(null)}>
      <h2 id="remove-title">Remove document?</h2>
      <p className="my-3 break-all font-medium">{removing?.filename}</p>
      <p className="muted">This archives the file and withdraws its evidence from review and autofill. The original file, saved company facts and audit history are retained.</p>
      {removeError && <p role="alert" className="note mt-3" data-tone="bad">{removeError}</p>}
      <div className="flex justify-end gap-3 mt-6">
        <button className="quiet" disabled={busy} onClick={()=>dialog.current?.close()}>Cancel</button>
        <button className="quiet danger" disabled={busy} onClick={confirmRemoval}>{busy?"Removing…":"Remove"}</button>
      </div>
    </dialog>
    <AddCompanyModal isOpen={isAddModalOpen} onClose={()=>setIsAddModalOpen(false)} onSubmit={onCreateCompany}/>
    {children}
    {!selectedCompany ? <p className="ledger muted p-8 text-center">Add or select a company to upload documents.</p> : <>
      <section className={"dropzone "+(isDragging?"dragging":"")} onDragOver={e=>{e.preventDefault();setIsDragging(true)}}
        onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setIsDragging(false)}} onDrop={onDrop}>
        <div className="papers" aria-hidden="true"><i/><i/><i><UploadCloud size={27} strokeWidth={1.5}/></i></div>
        <div className="relative">
          <h2>{isDragging?"Release to upload":"Drop supporting documents here"}</h2>
          <p className="muted">For {selectedCompany.name}. PDF, JPG, PNG, Word, Excel or CSV, up to 25 MB each.</p>
          <p className="muted">Auto-detect keeps recognised signed AOC-4 and Board forms separate for comparison. Expand a file to see its evidence.</p>
          <select className="mt-3" aria-label="Document category" value={docType} onChange={e=>setDocType(e.target.value)}>
            <option value="unclassified">Auto-detect type</option>
            <option value="board_resolution">Board resolution</option>
            <option value="previous_roc_filing">AOC-4 as input</option>
            <option value="signed_reference">Signed form · compare only</option>
            <option value="financial_statement">Financial statements</option>
            <option value="shareholding_pattern">Shareholding pattern</option>
            <option value="agm_notice">AGM notice</option>
          </select>
        </div>
        <label className="action relative">
          {queueNote?<LoaderCircle className="animate-spin" size={16}/>:<Plus size={17}/>}
          {queueNote?"Processing":"Choose files"}
          <input type="file" className="sr-only" multiple disabled={!!queueNote}
            accept={ACCEPTED_EXTENSIONS.join(",")} onChange={e=>{void handleFiles(e.target.files);e.target.value=""}}/>
        </label>
      </section>
      {queueNote && <p role="status" className="note mt-4">{queueNote}</p>}
      {uploadError && <p role="alert" className="note mt-4" data-tone="bad">{uploadError}</p>}
      <ul aria-label="Document checklist" className="ledger checklist">
        {GUIDE_CATEGORIES.map(cat => {
          const present = companyDocs.some(d => {
            const labels = d.detectedLabels?.length ? d.detectedLabels : [d.docType];
            if (cat.key === "trial_balance_schedule" && ["xlsx", "csv"].includes(d.fileType)) return true;
            return labels.some(l => cat.matchLabels.includes(l));
          });
          const Icon = present ? CircleCheck : cat.required ? CircleAlert : CircleDashed;
          return <li key={cat.key} data-tone={present ? "ok" : cat.required ? "warn" : undefined}>
            <Icon size={18}/><div>{cat.label}
              <small>{present ? "Uploaded" : cat.required ? "Missing (required)" : "Optional or conditional"}</small></div>
          </li>;
        })}
      </ul>
      <h2 className="list-title">Uploaded files <span>{companyDocs.length}</span></h2>
      <div className="ledger">
        {!companyDocs.length && <p className="muted p-8 text-center">Your uploaded files will appear here.</p>}
        {companyDocs.map(doc=>{
          const sheet=["xlsx","csv"].includes(doc.fileType);
          const Icon=sheet?FileSpreadsheet:FileText;
          return <div key={doc.id} className="file-row">
            <div className={"file-icon "+(sheet?"sheet":doc.fileType)}><Icon size={19}/></div>
            <details className="min-w-0 flex-1">
              <summary title={doc.filename}><div className="truncate">{doc.filename}</div>
                <small>
                  {(doc.detectedLabels?.length ? doc.detectedLabels.join(", ") : doc.docType).replaceAll("_"," ")}
                  {" · "}{(doc.detectedFormat ?? doc.fileType).replaceAll("_"," ").toUpperCase()}
                  {" · "}{formatBytes(doc.fileSizeBytes)} · {doc.pageCount} {doc.pageCount===1?"page":"pages"}
                  {doc.requiresManualConfirmation ? " · Manual confirmation needed" : ""}
                </small>
              </summary>
              {doc.supportingEvidence?.length ? <section className="my-3 max-h-80 overflow-y-auto text-sm">
                <strong>{doc.docType==="signed_reference" ? "Signed comparison only" : "Additional source evidence"}</strong>
                {doc.supportingEvidence.map((row,i)=><div className="py-2 break-words" key={i}>
                  <b>{row.key.replace(/([a-z])([A-Z])/g,"$1 $2")}</b> · {row.value}
                  <div className="muted">{row.source}</div>
                </div>)}
              </section> : null}
              <p className="muted break-all">{doc.filename} · Uploaded by {doc.uploadedBy} · Scan {doc.scanStatus}</p>
            </details>
            <div className="file-state"><StatusBadge status={doc.processingStatus}/>
              {["infected","error"].includes(doc.scanStatus)&&<StatusBadge status={doc.scanStatus}/>}
              {doc.processingStatus === "failed" && doc.errorMessage && (
                <div className="max-w-[260px] text-right text-xs mt-1">
                  {doc.errorMessage}
                </div>
              )}</div>
            {["failed","uploaded"].includes(doc.processingStatus)&&<button className="quiet small" onClick={()=>onTriggerExtraction(doc.id)}>Extract</button>}
            <button className="review-link" aria-label={"Review "+doc.filename} onClick={()=>onOpenInReview(doc.id)}><span>Review</span><ArrowRight size={15}/></button>
            {onRemoveDocument && <button className="remove-file" title="Remove document" aria-label={"Remove "+doc.filename}
              onClick={()=>{setRemoving(doc);setRemoveError("");dialog.current?.showModal()}}><Trash2 size={16}/></button>}
          </div>
        })}
      </div>
    </>}
  </div>;
}
