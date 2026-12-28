import { useRef, useState, type DragEvent } from "react";
import { Trash2, FileText, Plus, ArrowRight, UploadCloud, LoaderCircle, FileSpreadsheet } from "lucide-react";
import type { CreateCompanyInput } from "../api/client.js";
import { AddCompanyModal } from "../components/companies/AddCompanyModal.js";
import type {
  CompanyRecord,
  DataMode,
  DocumentRecord,
} from "../types/workspace.js";
import { StatusBadge } from "../components/ui/StatusBadge.js";

interface CompanyDocumentsPageProps {
  companies: CompanyRecord[];
  selectedCompanyId: string;
  onSelectCompany: (companyId: string) => void;
  documents: DocumentRecord[];
  dataMode: DataMode;
  onCreateCompany: (payload: CreateCompanyInput) => Promise<void>;
  onUploadDocument: (file: File, docType: string) => Promise<void>;
  onTriggerExtraction: (documentId: string) => void;
  onRemoveDocument?: (id:string)=>Promise<void>;
  onOpenInReview: (documentId: string) => void;
}

const ACCEPTED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png", ".docx", ".xlsx", ".csv"];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function CompanyDocumentsPage({
  companies,
  selectedCompanyId,

  documents,
  dataMode,
  onCreateCompany,
  onUploadDocument,
  onTriggerExtraction,
  onRemoveDocument,
  onOpenInReview,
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
    for (const [index,file] of batch.entries()) {
      setQueueNote("Processing " + (index+1) + " of " + batch.length + " · " + file.name);
      try { await onUploadDocument(file, docType); }
      catch (err) { failures.push(file.name + " — " + (err instanceof Error ? err.message : "Upload failed")); }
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
      <h1>Documents</h1>
      <button className="quiet" onClick={()=>setIsAddModalOpen(true)}><Plus size={15}/> Add Company</button>
    </div>
    <dialog ref={dialog} className="remove-dialog" aria-labelledby="remove-title"
      onCancel={e=>{if(busy)e.preventDefault()}} onClose={()=>setRemoving(null)}>
      <h2 id="remove-title">Remove document?</h2>
      <p className="my-3 break-all font-medium">{removing?.filename}</p>
      <p className="muted">{dataMode==="live"
        ? "This archives the file and withdraws its evidence from review and autofill. The original file, saved company facts and audit history are retained."
        : "This removes the file and its evidence from this demo session."}</p>
      {removeError && <p role="alert" className="mt-3 text-rose-300">{removeError}</p>}
      <div className="flex justify-end gap-3 mt-6">
        <button className="quiet" disabled={busy} onClick={()=>dialog.current?.close()}>Cancel</button>
        <button className="quiet danger" disabled={busy} onClick={confirmRemoval}>{busy?"Removing…":"Remove"}</button>
      </div>
    </dialog>
    <AddCompanyModal isOpen={isAddModalOpen} onClose={()=>setIsAddModalOpen(false)} onSubmit={onCreateCompany}/>
    {!selectedCompany ? <p className="muted">Add or select a company to upload documents.</p> : <>
      <section className={"dropzone "+(isDragging?"dragging":"")} onDragOver={e=>{e.preventDefault();setIsDragging(true)}}
        onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setIsDragging(false)}} onDrop={onDrop}>
        <div className="papers" aria-hidden="true"><i/><i/><i><UploadCloud size={27} strokeWidth={1.5}/></i></div>
        <div className="relative">
          <h2>{isDragging?"Release to upload":"Drop documents here"}</h2>
          <p className="muted">PDF, JPG, PNG, Word, Excel or CSV · 25 MB per file</p>
          <select className="classification" aria-label="Document category" value={docType} onChange={e=>setDocType(e.target.value)}>
            <option value="unclassified">Auto-detect type</option>
            <option value="board_resolution">Board resolution</option>
            <option value="dir2_consent">DIR-2 consent</option>
            <option value="financial_statement">Financial statements</option>
            <option value="shareholding_pattern">Shareholding pattern</option>
            <option value="agm_notice">AGM notice</option>
          </select>
        </div>
        <label className="action relative">
          {queueNote?<LoaderCircle className="animate-spin" size={16}/>:<Plus size={17}/>}
          {queueNote?"Processing":"Choose files"}
          <input type="file" className="sr-only" multiple={dataMode==="live"} disabled={!!queueNote}
            accept={ACCEPTED_EXTENSIONS.join(",")} onChange={e=>{void handleFiles(e.target.files);e.target.value=""}}/>
        </label>
      </section>
      {queueNote && <p role="status" className="mt-3 text-sm text-teal-300">{queueNote}</p>}
      {uploadError && <p role="alert" className="mt-3 text-sm text-rose-300">{uploadError}</p>}
      <h2 className="list-title">Uploaded files <span>{companyDocs.length}</span></h2>
      <div className="ledger">
        {!companyDocs.length && <p className="muted p-7 text-center">Your uploaded files will appear here.</p>}
        {companyDocs.map(doc=>{
          const sheet=["xlsx","csv"].includes(doc.fileType);
          const Icon=sheet?FileSpreadsheet:FileText;
          return <div key={doc.id} className="file-row">
            <div className={"file-icon "+(sheet?"sheet":doc.fileType)}><Icon size={19}/></div>
            <details className="min-w-0 flex-1">
              <summary title={doc.filename}><div className="truncate">{doc.filename}</div>
                <small>{doc.docType.replaceAll("_"," ")} · {formatBytes(doc.fileSizeBytes)} · {doc.pageCount} {doc.pageCount===1?"page":"pages"}</small>
              </summary>
              <p className="muted break-all">{doc.filename} · Uploaded by {doc.uploadedBy} · Scan {doc.scanStatus}</p>
            </details>
            <div className="file-state"><StatusBadge status={doc.processingStatus}/>
              {["infected","error"].includes(doc.scanStatus)&&<StatusBadge status={doc.scanStatus}/>}</div>
            {["failed","uploaded"].includes(doc.processingStatus)&&<button className="quiet" onClick={()=>onTriggerExtraction(doc.id)}>Extract</button>}
            <button className="review-link" aria-label={"Review "+doc.filename} onClick={()=>onOpenInReview(doc.id)}><span>Review</span><ArrowRight size={15}/></button>
            {onRemoveDocument && <button className="remove-file" title="Remove document" aria-label={"Remove "+doc.filename}
              onClick={()=>{setRemoving(doc);setRemoveError("");dialog.current?.showModal()}}><Trash2 size={16}/></button>}
          </div>
        })}
      </div>
    </>}
  </div>;
}
