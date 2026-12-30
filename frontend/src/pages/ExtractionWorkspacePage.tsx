import {OriginalPdf} from "./OriginalPdf.js";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Search,
  ShieldCheck,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { getFormMapping, isConfidenceUncertain } from "@mca-autopilot/schemas";
import type {
  DocumentRecord,
  ExtractionFieldItem, ReviewFilter,
} from "../types/workspace.js";
import { Flow } from "../components/ui/FilingFlow.js";
import { StatusBadge } from "../components/ui/StatusBadge.js";

interface ExtractionWorkspacePageProps {
  filter: ReviewFilter;
  onFilter: (value:ReviewFilter)=>void;
  documents: DocumentRecord[];
  fields: ExtractionFieldItem[];
  activeDocumentId: string | null;
  liveError?: string | null;
  onSelectDocument: (docId: string) => void;
  accessToken?:string;
  onApproveField: (fieldId: string, candidateId?: string) => void;
  onCorrectField: (fieldId: string, correctedValue: string) => void;
  onRejectField: (fieldId: string) => void;
  onPromoteToFact: (fieldId: string) => void;
  children?: ReactNode;
}

const WORKFLOW_STEPS = ["Upload", "Check details", "CA approval"];
const REVIEW_LABELS: Record<string, string> = { edited: "Corrected", pending: "For review" };

export function ExtractionWorkspacePage({
  filter, onFilter,
  documents,
  fields,
  activeDocumentId,
  liveError,
  onSelectDocument,
  onApproveField,
  accessToken, onCorrectField,
  onRejectField,
  onPromoteToFact,
  children,
}: ExtractionWorkspacePageProps) {
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [zoom, setZoom] = useState<number>(100);
  const [textOnly,useText]=useState(false);
  const [docSearch, setDocSearch] = useState<string>("");
  const [manualValue, setManualValue] = useState<string>("");

  const selectedField = useMemo(
    () => (selectedFieldId ? fields.find((f) => f.id === selectedFieldId) ?? null : null),
    [fields, selectedFieldId],
  );

  const currentDoc = useMemo(() => {
    if (activeDocumentId) {
      const found = documents.find((d) => d.id === activeDocumentId);
      if (found) return found;
    }
    if (selectedField?.sourceDocumentId) {
      const found = documents.find((d) => d.id === selectedField.sourceDocumentId);
      if (found) return found;
    }
    return documents[0] ?? null;
  }, [activeDocumentId, documents, selectedField]);

  useEffect(() => {
    if (selectedField) {
      setManualValue(selectedField.verifiedValue ?? selectedField.extractedValue ?? "");
      if (selectedField.sourceDocumentId) {
        onSelectDocument(selectedField.sourceDocumentId);
      }
      if (selectedField.pageNumber) {
        setPageNumber(selectedField.pageNumber);
      }
    }
  }, [selectedField?.id]);

  const [preview,show]=useState<{id:string;pages:{pageNumber:number;text:string}[]}>();
  useEffect(()=>{
    const controller=new AbortController();
    if(accessToken&&currentDoc?.objectUrl){
      const id=currentDoc.id;
      fetch(currentDoc.objectUrl.replace(/\/file$/,"/pages"),{headers:{Authorization:"Bearer "+accessToken},signal:controller.signal})
        .then(r=>r.ok?r.json():null).then(data=>{if(!controller.signal.aborted)show({id,pages:data?.pages??[]})})
        .catch(()=>{if(!controller.signal.aborted)show(undefined)});
    }
    return ()=>controller.abort();
  },[currentDoc?.id,accessToken]);
  const pages=preview&&currentDoc&&preview.id===currentDoc.id?preview.pages.map(p=>({pageNumber:p.pageNumber,heading:currentDoc.filename+" · "+p.pageNumber,lines:p.text.split("\n")})):currentDoc?.pages??[];
  const totalPages = pages.length || 1;
  const clampedPage = Math.min(Math.max(1, pageNumber), totalPages);
  const pageData =
    pages.find((p) => p.pageNumber === clampedPage) ?? pages[0];

  const dir12Mapping = getFormMapping(selectedField?.formType ?? "AOC-4");
  const isLowConfidence = selectedField
    ? isConfidenceUncertain(dir12Mapping, selectedField.fieldKey, selectedField.confidenceScore)
    : false;

  const [query,search]=useState("");
  const visibleFields = fields.filter(field=>{
    if(![field.fieldLabel,field.fieldKey,field.extractedValue,field.verifiedValue].join(" ").toLowerCase().includes(query.toLowerCase().trim()))return false;
    if (filter === "pending") return field.reviewStatus==="pending";
    if (filter === "conflict") return field.validationStatus==="conflict";
    if (filter === "verified") return ["approved","edited"].includes(field.reviewStatus);
    return true;
  });
  const companyFields = visibleFields.filter((f) => ["companyName","cin","companyEmail","registeredOffice","financialYear","financialYearStart","financialYearEnd","directorDin","auditorName","auditorFrn","membershipNumber","adt1Srn"].includes(f.fieldKey));
  const directorFields = visibleFields.filter(f=>!companyFields.includes(f));

  const reviewCount=fields.filter(f=>f.candidates.length||f.verifiedValue).length;

  function handleSelectField(fieldId: string) {
    setSelectedFieldId(fieldId);
    const field=fields.find(f=>f.id===fieldId);
    if(field?.sourceDocumentId)onSelectDocument(field.sourceDocumentId);
    if(field?.pageNumber)setPageNumber(field.pageNumber);
    useText(false);setDocSearch("");
    setInspectorOpen(false);
  }

  function renderFieldGroup(title: string, group: ExtractionFieldItem[]) {
    if (!group.length) return null;
    return <div>
      <h3 className="pane-section flex justify-between">{title} <span>{group.length} {group.length === 1 ? "field" : "fields"}</span></h3>
      {group.map((field) => (
        <button key={field.id} type="button" className="field-row" aria-pressed={selectedField?.id === field.id} onClick={() => handleSelectField(field.id)}>
          <div>
            <span className="text-(--soft)">{field.fieldLabel}</span>
            <span className="flex flex-wrap items-center gap-1.5">
              {/* A valid value only needs its review status. */}
              {field.validationStatus !== "valid" && <StatusBadge status={field.validationStatus} />}
              <StatusBadge status={field.reviewStatus} label={REVIEW_LABELS[field.reviewStatus]} />
            </span>
          </div>
          <div>
            <strong>{field.validationStatus === "conflict" ? "Several values, compare the sources" : field.verifiedValue ?? field.extractedValue ?? "—"}</strong>
            <small>{[field.pageNumber && `Page ${field.pageNumber}`, field.confidenceScore !== null && `${Math.round(field.confidenceScore * 100)}% sure`].filter(Boolean).join(", ")}</small>
          </div>
        </button>
      ))}
    </div>;
  }

  return (
    <div className="desk">
      <div className="heading flex-wrap">
        <div>
          <h1>Check filing details<span className="sr-only">Document Extraction & Verification Workspace</span></h1>
          <p className="muted">Compare the values with the original. Fix exceptions, then submit the complete filing to the CA.</p>
        </div>
        <Flow label="Filing steps" steps={WORKFLOW_STEPS} current={fields.length ? 1 : 0}/>
      </div>
      {children}

      {fields.length===0 && <div role="status" className="note mb-4" data-tone="warn"><AlertTriangle size={18}/><p><strong>No filing details yet.</strong> {liveError || (currentDoc?.processingStatus==="failed" ? "Document processing failed. Check the selected company CIN and filing type, then upload again." : "Check that the document was uploaded under this company, filing type and financial year.")}</p></div>}
      {fields.length>0&&accessToken&&<p className="muted mb-4">Checks run again after every change. <a href="#package-review">See the automatic checks</a></p>}
      <div className="review-panes grid gap-4">
        <section aria-label="Original Document Viewer" className="ledger">
          <div className="pane-head">
            <select
              aria-label="Source Document"
              value={currentDoc?.id ?? ""}
              onChange={(e) => {
                onSelectDocument(e.target.value);
                setPageNumber(1);
              }}
            >
              {documents.length === 0 ? (
                <option value="">No uploaded documents</option>
              ) : (
                documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.filename}
                  </option>
                ))
              )}
            </select>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="search min-w-[170px] flex-1">
                <Search size={16} />
                <input type="text" aria-label="Search text on this page" value={docSearch} onChange={(e) => setDocSearch(e.target.value)}
                  placeholder="Search this page" />
              </div>
              <div className="flex items-center">
                <button type="button" className="icon-button" aria-label="Previous Page" disabled={clampedPage <= 1}
                  onClick={() => setPageNumber((p) => Math.max(1, p - 1))}><ChevronLeft size={17} /></button>
                <span className="whitespace-nowrap">Page {clampedPage} of {totalPages}</span>
                <button type="button" className="icon-button" aria-label="Next Page" disabled={clampedPage >= totalPages}
                  onClick={() => setPageNumber((p) => Math.min(totalPages, p + 1))}><ChevronRight size={17} /></button>
              </div>
              <div className="flex items-center">
                <button type="button" className="icon-button" aria-label="Zoom Out" disabled={zoom <= 75}
                  onClick={() => setZoom((z) => Math.max(75, z - 15))}><ZoomOut size={17} /></button>
                <span className="w-10 text-center">{zoom}%</span>
                <button type="button" className="icon-button" aria-label="Zoom In" disabled={zoom >= 145}
                  onClick={() => setZoom((z) => Math.min(145, z + 15))}><ZoomIn size={17} /></button>
              </div>
            </div>
          </div>

          {currentDoc?.fileType==="pdf" && currentDoc.objectUrl && accessToken && <div className="flex items-center justify-between gap-3 px-5.5 py-2 text-(--soft)"><button className="quiet small" onClick={()=>{useText(!textOnly);setDocSearch("")}}>{textOnly?"Original PDF":"Text view"}</button><span>{docSearch.trim()?"Matching text on this page":textOnly?"Extracted text":"Original PDF"}</span></div>}
          <div className="pane-body bg-(--wash)">
            {!currentDoc ? (
              <p className="muted p-8 text-center">Upload a document to see it here.</p>
            ) : currentDoc.fileType==="pdf" && currentDoc.objectUrl && accessToken && !textOnly && !docSearch.trim() ? (
              <OriginalPdf key={currentDoc.id} url={currentDoc.objectUrl} token={accessToken} page={clampedPage} zoom={zoom}
                y={selectedField?.validationStatus!=="conflict"&&selectedField?.sourceDocumentId===currentDoc.id&&selectedField.pageNumber===clampedPage?Number(selectedField.evidenceSnippet?.match(/, y (\d+)/)?.[1])||undefined:undefined}/>
            ) : !accessToken && currentDoc.objectUrl &&
              (currentDoc.fileType === "jpg" || currentDoc.fileType === "png") ? (
              <img
                src={currentDoc.objectUrl}
                alt={currentDoc.filename}
                style={{ transform: `scale(${zoom / 100})`, transformOrigin: "top left" }}
                className="max-w-full"
              />
            ) : (
              <div className="sheet" style={{ fontSize: `${Math.round((14 * zoom) / 100)}px` }}>
                <h3>{currentDoc.filename}, page {clampedPage}</h3>
                {(pageData?.lines ?? []).map((line, idx) => {
                  const snippet = selectedField?.evidenceSnippet;
                  const matchesSelected =
                    Boolean(snippet) &&
                    selectedField?.sourceDocumentId === currentDoc.id &&
                    selectedField?.pageNumber === clampedPage &&
                    line.toLowerCase().includes(snippet!.toLowerCase());
                  const matchesSearch =
                    docSearch.trim().length > 0 &&
                    line.toLowerCase().includes(docSearch.trim().toLowerCase());
                  return <p key={idx} className={matchesSelected || matchesSearch ? "found" : undefined}>{line}</p>;
                })}
              </div>
            )}
          </div>
        </section>

        <section aria-label="Extracted Structured Information" className="ledger">
          <div className="pane-head">
            <div className="flex items-center justify-between gap-3">
              <h2>Filing details</h2>
              <span className="text-(--soft)">{reviewCount} of {fields.length} filled</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <div className="search min-w-[170px] flex-1">
                <Search size={16} />
                <input type="text" aria-label="Find a field" placeholder="Find a field or amount" value={query} onChange={e=>search(e.target.value)}/>
              </div>
              <select aria-label="Show" value={filter} onChange={e=>onFilter(e.target.value as ReviewFilter)}>
                <option value="all">All fields</option>
                <option value="pending">For review</option>
                <option value="conflict">Conflicts</option>
                <option value="verified">Reviewed or corrected</option>
              </select>
            </div>
          </div>
          {selectedField&&<div className="flex items-center gap-3 border-b border-(--edge) px-5.5 py-3">
            <div className="min-w-0 flex-1"><strong className="font-semibold">{selectedField.fieldLabel}</strong>
              <p className="muted break-words">{selectedField.evidenceSnippet ?? "No source text"}</p></div>
            <button type="button" className="action small" aria-expanded={inspectorOpen} onClick={() => setInspectorOpen((o) => !o)}>
              <Edit3 size={15} /> Edit details
            </button>
          </div>}
          <div className="pane-body pb-3">
            {fields.length > 0 && !visibleFields.length && <p className="muted p-8 text-center">No field matches.</p>}
            {renderFieldGroup("Company information", companyFields)}
            {renderFieldGroup("Financials and reports", directorFields)}
          </div>
        </section>
      </div>

      {inspectorOpen && selectedField && (
        <aside aria-label="Field Inspector Drawer" className="review-inspector" onKeyDown={(e) => { if (e.key === "Escape") setInspectorOpen(false); }}>
          <div className="flex items-start justify-between gap-3 border-b border-(--edge) px-6 py-5">
            <div className="min-w-0 space-y-2">
              <h2>{selectedField.fieldLabel}</h2>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={selectedField.validationStatus} />
                <StatusBadge status={selectedField.reviewStatus} label={REVIEW_LABELS[selectedField.reviewStatus]} />
                {selectedField.confidenceScore !== null && <span className="tag" data-tone={isLowConfidence ? "warn" : undefined}>{Math.round(selectedField.confidenceScore * 100)}% sure</span>}
              </div>
            </div>
            <button type="button" className="icon-button" aria-label="Close Inspector" autoFocus onClick={() => setInspectorOpen(false)}><X size={18} /></button>
          </div>

          <div className="flex-1 space-y-6 overflow-y-auto p-6">
            {(selectedField.validationMessage || isLowConfidence) && (
              <div className="note" data-tone="warn"><AlertTriangle size={18} />
                <p><strong>Check this by hand.</strong> {selectedField.validationMessage ?? "The reader was not sure enough about this value."}</p>
              </div>
            )}

            <section>
              <h3 className="muted">Value in the document</h3>
              <p className="text-lg font-semibold break-words">{selectedField.extractedValue ?? "—"}</p>
              <p className="muted">{selectedField.sourceDocumentName ?? "No source document"}{selectedField.pageNumber ? `, page ${selectedField.pageNumber}` : ""}</p>
              {selectedField.evidenceSnippet && <blockquote className="mt-2 rounded-lg bg-(--wash) px-3 py-2 break-words">“{selectedField.evidenceSnippet}”</blockquote>}
            </section>

            {selectedField.candidates.length > 0 && (
              <section>
                <h3 className="font-semibold">{selectedField.candidates.length === 1 ? "Value found" : `${selectedField.candidates.length} values found`}</h3>
                <div className="rows">
                  {selectedField.candidates.map((cand) => (
                    <div key={cand.id} className="space-y-2 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <strong className="min-w-0 font-semibold break-words">{cand.extractedValue}</strong>
                        <StatusBadge status={cand.status} />
                      </div>
                      <p className="muted break-words">{cand.documentName}, page {cand.pageNumber}, {Math.round(cand.confidenceScore * 100)}% sure</p>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="action small" onClick={() => onApproveField(selectedField.id, cand.id)}>Use this value</button>
                        {cand.documentId&&<button type="button" className="quiet small" onClick={()=>{onSelectDocument(cand.documentId);setPageNumber(cand.pageNumber);setInspectorOpen(false);setDocSearch("");useText(false)}}>View source</button>}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="space-y-3 border-t border-(--edge) pt-5">
              <label className="field">Correct value
                <input id="ca-correction-input" type="text" value={manualValue} onChange={(e) => setManualValue(e.target.value)} />
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="action small" onClick={() => onCorrectField(selectedField.id, manualValue)}>Save correction</button>
                <button type="button" className="quiet small" onClick={() => onRejectField(selectedField.id)}><X size={15} /> Reject value</button>
              </div>
              {["cin","companyName"].includes(selectedField.fieldKey) && <div>
                <button type="button" className="quiet small" disabled={selectedField.reviewStatus !== "approved" && selectedField.reviewStatus !== "edited"}
                  onClick={() => onPromoteToFact(selectedField.id)}><ShieldCheck size={15} /> Save for future filings</button>
                <p className="muted">Optional. Available once the value is approved or corrected.</p>
              </div>}
            </section>

            {selectedField.reviewedBy && (
              <p className="muted border-t border-(--edge) pt-4">
                Last reviewed by {selectedField.reviewedBy}
                {selectedField.reviewedAt ? ` on ${new Date(selectedField.reviewedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : ""}
              </p>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
