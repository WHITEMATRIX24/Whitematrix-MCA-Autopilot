import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  FileSearch,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { getFormMapping, isConfidenceUncertain } from "@mca-autopilot/schemas";
import type {
  DataMode,
  DocumentRecord,
  ExtractionFieldItem, ReviewFilter,
} from "../types/workspace.js";
import { StatusBadge } from "../components/ui/StatusBadge.js";

interface ExtractionWorkspacePageProps {
  filter: ReviewFilter;
  onFilter: (value:ReviewFilter)=>void;
  documents: DocumentRecord[];
  fields: ExtractionFieldItem[];
  activeDocumentId: string | null;
  dataMode: DataMode;
  liveError?: string | null;
  onSelectDocument: (docId: string) => void;
  accessToken?:string;
  onApproveField: (fieldId: string, candidateId?: string) => void;
  onBulkApprove?: (ids: string[]) => Promise<string>;
  onCorrectField: (fieldId: string, correctedValue: string) => void;
  onRejectField: (fieldId: string) => void;
  onPromoteToFact: (fieldId: string) => void;
}

const WORKFLOW_STEPS = ["Upload", "Check details", "CA approval"] as const;

export function ExtractionWorkspacePage({
  filter, onFilter,
  documents,
  fields,
  activeDocumentId,
  dataMode,
  liveError,
  onSelectDocument,
  onApproveField,
  onBulkApprove,
  accessToken, onCorrectField,
  onRejectField,
  onPromoteToFact,
}: ExtractionWorkspacePageProps) {
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [zoom, setZoom] = useState<number>(100);
  const [docSearch, setDocSearch] = useState<string>("");
  const [bulkBusy,setBulkBusy] = useState(false);
  const [bulkNotice,setBulkNotice] = useState("");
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

  const visibleFields = fields.filter(field=>{
    if (filter === "pending") return field.reviewStatus==="pending";
    if (filter === "conflict") return field.validationStatus==="conflict";
    if (filter === "verified") return ["approved","edited"].includes(field.reviewStatus);
    return true;
  });
  const companyFields = visibleFields.filter((f) => dataMode==="demo"?f.category==="Company Information":
    ["companyName","cin","companyEmail","registeredOffice","financialYear","financialYearStart","financialYearEnd","directorDin","auditorName","auditorFrn","membershipNumber","adt1Srn"].includes(f.fieldKey));
  const directorFields = visibleFields.filter(f=>!companyFields.includes(f));

  const verifiedCount = fields.filter(
    (f) => f.reviewStatus === "approved" || f.reviewStatus === "edited",
  ).length;
  const eligible = fields.filter(f => f.reviewStatus === "pending" && f.validationStatus === "valid" && f.candidates.some(c => c.status === "selected" && c.extractedValue.trim()) && !isConfidenceUncertain(getFormMapping(f.formType), f.fieldKey, f.confidenceScore));
  const reviewCount=fields.filter(f=>f.candidates.length||f.verifiedValue).length;
  const readyCount = fields.filter(f => f.validationStatus === "valid" && ["approved","edited"].includes(f.reviewStatus) && f.verifiedValue?.trim()).length;
  const currentWorkflowIndex =
    fields.length === 0 ? 0 : readyCount === reviewCount ? 2 : 1;

  function handleSelectField(fieldId: string) {
    setSelectedFieldId(fieldId);
    setInspectorOpen(true);
  }

  function renderFieldGroup(title: string, group: ExtractionFieldItem[]) {
    return (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {title}
          </h3>
          <span className="font-mono-data text-[11px] text-slate-500">
            {group.length} fields
          </span>
        </div>

        {group.length === 0 ? (
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 text-xs text-slate-400">
            No fields extracted in this group yet.
          </div>
        ) : (
          <div className="space-y-2">
            {group.map((field) => {
              const isSelected = selectedField?.id === field.id && inspectorOpen;
              const displayVal = field.verifiedValue ?? field.extractedValue ?? "—";
              const reviewLabel =
                field.reviewStatus === "edited"
                  ? "Corrected"
                  : field.reviewStatus === "pending"
                    ? "Pending review"
                    : field.reviewStatus;

              return (
                <button
                  key={field.id}
                  type="button"
                  onClick={() => handleSelectField(field.id)}
                  className={`w-full rounded-xl border p-3.5 text-left transition-all ${
                    isSelected
                      ? "border-teal-400/50 bg-teal-500/10 shadow-sm"
                      : "border-white/[0.07] bg-white/[0.03] hover:border-white/15 hover:bg-white/[0.05]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-300">
                      {field.fieldLabel}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {field.confidenceScore !== null && (
                        <span className="font-mono-data text-[11px] text-slate-400">
                          {Math.round(field.confidenceScore * 100)}%
                        </span>
                      )}
                      <StatusBadge status={field.validationStatus} />
                      <StatusBadge status={field.reviewStatus} label={reviewLabel} />
                    </div>
                  </div>

                  <div className="mt-1.5 flex items-baseline justify-between gap-3">
                    <span className="font-mono-data text-sm font-semibold text-white break-all">
                      {displayVal}
                    </span>
                    <span className="shrink-0 text-[11px] text-slate-400">
                      {field.pageNumber ? `p. ${field.pageNumber}` : ""}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Workflow Clarity */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-white tracking-tight">
            Check filing details<span className="sr-only">Document Extraction & Verification Workspace</span>
          </h1>
          <p className="mt-0.5 text-sm text-slate-400">
            Check the information against your document. Approve correct details or edit mistakes.
          </p>
        </div>

        {/* Subtle Workflow Stepper */}
        <div
          aria-label="Filing Workflow"
          className="glass-panel flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs"
        >
          {WORKFLOW_STEPS.map((step, idx) => {
            const active = idx === currentWorkflowIndex;
            const done = idx < currentWorkflowIndex;
            return (
              <div key={step} className="flex items-center gap-1.5">
                <span
                  className={`rounded-full px-2 py-0.5 font-medium ${
                    active
                      ? "bg-teal-500/20 text-teal-300 border border-teal-500/30"
                      : done
                        ? "text-teal-400"
                        : "text-slate-500"
                  }`}
                >
                  {step}
                </span>
                {idx < WORKFLOW_STEPS.length - 1 && (
                  <ArrowRight className="h-3 w-3 text-slate-600" />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {fields.length===0 && <div role="status" className="glass-panel rounded-xl p-4"><strong>No filing details available yet</strong><p>{liveError || (currentDoc?.processingStatus==="failed" ? "Document processing failed. Check the selected company CIN and filing type, then upload again." : "Check that the document was uploaded under this company, filing type and financial year.")}</p></div>}
      <div className="glass-panel rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><div className="text-sm font-semibold">{reviewCount > 0 && readyCount === reviewCount ? "All extracted details approved" : readyCount+" of "+reviewCount+" details approved"}</div><p className="text-xs text-slate-400">{reviewCount > 0 && readyCount === reviewCount ? "Review the package and its validation results above." : eligible.length+" ready to approve · "+(reviewCount-readyCount-eligible.length)+" need individual attention"}</p></div>
          {onBulkApprove && eligible.length > 0 && <button disabled={bulkBusy || !eligible.length} className="rounded-lg bg-teal-600 px-4 py-2 text-sm text-white disabled:opacity-40" onClick={async()=>{
            if (!window.confirm("Approve "+eligible.length+" valid fields? Confirm you have checked their values against the source documents.")) return;
            setBulkBusy(true); setBulkNotice("");
            try {setBulkNotice(await onBulkApprove(eligible.map(f=>f.id)));} catch(e){setBulkNotice(e instanceof Error?e.message:"Approval failed");} finally{setBulkBusy(false);}
          }}>{bulkBusy?"Approving…":"Approve checked details"}</button>}
        </div>
        <p className="text-xs text-slate-400">{reviewCount > 0 && readyCount === reviewCount ? "A CA partner must approve the current revision." : "Check each value before approving. Missing or conflicting details must be corrected individually."}</p>
        {bulkNotice && <p role="status" className="text-sm">{bulkNotice}</p>}
      </div>
      {/* Spacious 2-Column Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* LEFT COLUMN: Document Viewer */}
        <section
          aria-label="Original Document Viewer"
          className="lg:col-span-6 glass-panel flex flex-col rounded-2xl overflow-hidden"
        >
          <div className="border-b border-white/[0.08] bg-white/[0.02] px-4 py-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <select
                aria-label="Source Document"
                value={currentDoc?.id ?? ""}
                onChange={(e) => {
                  onSelectDocument(e.target.value);
                  setPageNumber(1);
                }}
                className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-100 focus:border-teal-400/50 focus:outline-none"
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
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Previous Page"
                  disabled={clampedPage <= 1}
                  onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                  className="rounded-md border border-white/10 bg-white/[0.04] p-1.5 hover:bg-white/[0.08] disabled:opacity-35"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="font-mono-data px-1.5 text-slate-300">
                  Page {clampedPage} / {totalPages}
                </span>
                <button
                  type="button"
                  aria-label="Next Page"
                  disabled={clampedPage >= totalPages}
                  onClick={() => setPageNumber((p) => Math.min(totalPages, p + 1))}
                  className="rounded-md border border-white/10 bg-white/[0.04] p-1.5 hover:bg-white/[0.08] disabled:opacity-35"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Zoom Out"
                  onClick={() => setZoom((z) => Math.max(75, z - 15))}
                  className="rounded-md border border-white/10 bg-white/[0.04] p-1.5 hover:bg-white/[0.08]"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="font-mono-data w-11 text-center">{zoom}%</span>
                <button
                  type="button"
                  aria-label="Zoom In"
                  onClick={() => setZoom((z) => Math.min(145, z + 15))}
                  className="rounded-md border border-white/10 bg-white/[0.04] p-1.5 hover:bg-white/[0.08]"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={docSearch}
                onChange={(e) => setDocSearch(e.target.value)}
                placeholder="Search within document..."
                className="w-full rounded-lg border border-white/10 bg-white/[0.04] py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-teal-400/50 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex-1 bg-slate-950/60 p-5 overflow-auto min-h-[520px]">
            {!currentDoc ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-400">
                Upload a supporting document in Company Documents to inspect it here.
              </div>
            ) : !accessToken && currentDoc.objectUrl &&
              (currentDoc.fileType === "jpg" || currentDoc.fileType === "png") ? (
              <img
                src={currentDoc.objectUrl}
                alt={currentDoc.filename}
                style={{ transform: `scale(${zoom / 100})`, transformOrigin: "top left" }}
                className="max-w-full rounded-lg border border-white/10 bg-white shadow-lg"
              />
            ) : (
              <div
                style={{ fontSize: `${Math.round((13 * zoom) / 100)}px` }}
                className="rounded-xl bg-white p-6 text-slate-900 shadow-lg space-y-3"
              >
                <div className="border-b border-slate-200 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {pageData?.heading ?? currentDoc.filename}
                </div>
                <div className="space-y-2 leading-relaxed">
                  {(pageData?.lines ?? []).map((line, idx) => {
                    const snippet = selectedField?.evidenceSnippet;
                    const matchesSelected =
                      Boolean(snippet) &&
                      selectedField?.sourceDocumentId === currentDoc.id &&
                      selectedField?.pageNumber === clampedPage &&
                      line.toLowerCase().includes(snippet!.toLowerCase());
                    const matchesSearch =
                      docSearch.trim().length > 0 &&
                      line.toLowerCase().includes(docSearch.toLowerCase());

                    return (
                      <p
                        key={idx}
                        className={`rounded px-2 py-1 ${
                          matchesSelected
                            ? "bg-teal-100 ring-1 ring-teal-500 font-medium text-teal-950"
                            : matchesSearch
                              ? "bg-amber-100 ring-1 ring-amber-400"
                              : ""
                        }`}
                      >
                        {line}
                      </p>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* RIGHT COLUMN: Compact Grouped Field List */}
        <section
          aria-label="Extracted Structured Information"
          className="lg:col-span-6 glass-panel rounded-2xl overflow-hidden flex flex-col"
        >
          <div className="border-b border-white/[0.08] bg-white/[0.02] px-5 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <FileSearch className="h-4 w-4 text-teal-400" />
              Filing details
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono-data text-xs text-slate-400">
                {verifiedCount}/{fields.length} verified
              </span>
              {selectedField && (
                <button
                  type="button"
                  onClick={() => setInspectorOpen((o) => !o)}
                  className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.05] px-2.5 py-1 text-xs text-slate-200 hover:bg-white/[0.1]"
                >
                  <SlidersHorizontal className="h-3 w-3 text-teal-400" />
                  {inspectorOpen ? "Close details" : "Edit details"}
                </button>
              )}
            </div>
          </div>

          <div className="p-4 space-y-6 overflow-y-auto max-h-[600px]">
            <label className="flex items-center gap-3 text-sm text-slate-300">Show
              <select value={filter} onChange={e=>onFilter(e.target.value as ReviewFilter)}
                className="rounded-xl bg-white/10 px-3 py-2 text-white">
                <option value="all">All fields</option>
                <option value="pending">Pending review</option>
                <option value="conflict">Conflicts</option>
                <option value="verified">Verified fields</option>
              </select>
            </label>
            {renderFieldGroup("Company Information", companyFields)}
            {renderFieldGroup(dataMode==="demo"?"Director Information":"AOC-4 financials and reports", directorFields)}
          </div>
        </section>
      </div>

      {/* PROGRESSIVE DISCLOSURE INSPECTOR DRAWER */}
      {inspectorOpen && selectedField && (
        <aside
          aria-label="Field Inspector Drawer"
          className="fixed inset-y-0 right-0 z-40 w-full max-w-md border-l border-white/10 bg-slate-950/92 backdrop-blur-2xl shadow-2xl flex flex-col"
        >
          <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                {selectedField.category}
              </div>
              <h2 className="text-base font-semibold text-white">
                {selectedField.fieldLabel}
              </h2>
            </div>
            <button
              type="button"
              aria-label="Close Inspector"
              onClick={() => setInspectorOpen(false)}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={selectedField.validationStatus} />
              <StatusBadge status={selectedField.reviewStatus} />
              {selectedField.confidenceScore !== null && (
                <span
                  className={`font-mono-data text-xs font-medium ${
                    isLowConfidence ? "text-amber-300" : "text-teal-300"
                  }`}
                >
                  Confidence: {Math.round(selectedField.confidenceScore * 100)}%
                </span>
              )}
            </div>

            {(selectedField.validationMessage || isLowConfidence) && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200 flex gap-2.5">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300 mt-0.5" />
                <div>
                  <div className="font-semibold">Manual Verification Required</div>
                  <div className="mt-0.5 text-amber-200/90">
                    {selectedField.validationMessage ??
                      "Confidence score is below the field threshold."}
                  </div>
                </div>
              </div>
            )}

            <div className="glass-surface rounded-xl p-3.5 text-xs space-y-1.5">
              <div className="font-semibold text-slate-200">Original Extracted Value</div>
              <div className="font-mono-data text-sm text-white">
                {selectedField.extractedValue ?? "—"}
              </div>
              <div className="text-slate-400 pt-1">
                {selectedField.sourceDocumentName ?? "—"} (Page{" "}
                {selectedField.pageNumber ?? "—"})
              </div>
              {selectedField.evidenceSnippet && (
                <div className="mt-1.5 rounded-lg border border-white/[0.08] bg-slate-950/60 px-2.5 py-2 font-mono-data text-[11px] text-slate-300">
                  “{selectedField.evidenceSnippet}”
                </div>
              )}
            </div>

            {selectedField.candidates.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-200">
                  Extraction Candidates ({selectedField.candidates.length})
                </div>
                {selectedField.candidates.map((cand) => (
                  <div
                    key={cand.id}
                    className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                      cand.status === "selected"
                        ? "border-teal-500/40 bg-teal-500/10"
                        : "border-white/[0.08] bg-white/[0.03]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-data font-semibold text-white">
                        {cand.extractedValue}
                      </span>
                      <span className="font-mono-data text-[11px] text-slate-400">
                        {Math.round(cand.confidenceScore * 100)}%
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {cand.documentName} · {cand.evidenceSnippet || "Page "+cand.pageNumber}
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <StatusBadge status={cand.status} />
                      <button
                        type="button"
                        onClick={() => onApproveField(selectedField.id, cand.id)}
                        className="rounded-md bg-teal-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-teal-500"
                      >
                        Select & Approve
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-3 border-t border-white/[0.08] pt-4">
              <label
                className="block text-xs font-semibold text-slate-200"
                htmlFor="ca-correction-input"
              >
                Correct value
              </label>
              <div className="flex gap-2">
                <input
                  id="ca-correction-input"
                  type="text"
                  value={manualValue}
                  onChange={(e) => setManualValue(e.target.value)}
                  className="flex-1 rounded-lg border border-white/10 bg-white/[0.05] px-3 py-2 font-mono-data text-xs text-white focus:border-teal-400/50 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => onCorrectField(selectedField.id, manualValue)}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-2 text-xs font-medium text-slate-100 hover:bg-white/[0.12]"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Save & approve
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => onApproveField(selectedField.id)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-500"
                >
                  <Check className="h-3.5 w-3.5" />
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => onRejectField(selectedField.id)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
                >
                  <X className="h-3.5 w-3.5" />
                  Reject
                </button>
              </div>

              {["cin","companyName"].includes(selectedField.fieldKey) && <button
                type="button"
                disabled={
                  selectedField.reviewStatus !== "approved" &&
                  selectedField.reviewStatus !== "edited"
                }
                onClick={() => onPromoteToFact(selectedField.id)}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-teal-400/30 bg-teal-500/15 px-3 py-2.5 text-xs font-semibold text-teal-200 hover:bg-teal-500/25 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-teal-300" />
                Save for future filings (optional)
              </button>}
            </div>

            {selectedField.reviewedBy && (
              <div className="border-t border-white/[0.08] pt-3 text-[11px] text-slate-400">
                Last reviewed by <strong className="text-slate-200">{selectedField.reviewedBy}</strong>
                {selectedField.reviewedAt
                  ? ` on ${new Date(selectedField.reviewedAt).toLocaleString()}`
                  : ""}
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
