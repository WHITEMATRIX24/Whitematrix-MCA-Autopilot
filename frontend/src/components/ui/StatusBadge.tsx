import type { ReviewStatus, ValidationStatus } from "@mca-autopilot/schemas";
import type { DocumentProcessingStatus } from "../../types/workspace.js";

export function StatusBadge({
  status,
  label,
}: {
  status: ValidationStatus | ReviewStatus | DocumentProcessingStatus | string;
  label?: string;
}) {
  const styles: Record<string, string> = {
    valid: "bg-teal-500/10 text-teal-300 border-teal-500/25",
    approved: "bg-teal-500/15 text-teal-300 border-teal-500/30",
    verified: "bg-teal-500/15 text-teal-300 border-teal-500/30",
    clean: "bg-teal-500/10 text-teal-300 border-teal-500/25",
    edited: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    awaiting_review: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    pending: "bg-white/[0.06] text-slate-300 border-white/10",
    queued: "bg-white/[0.06] text-slate-300 border-white/10",
    uploaded: "bg-white/[0.06] text-slate-300 border-white/10",
    scanning: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
    processing: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
    ocr_completed: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
    extracting: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
    uncertain: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    warning: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    conflict: "bg-orange-500/15 text-orange-300 border-orange-500/35",
    missing: "bg-rose-500/15 text-rose-300 border-rose-500/30",
    invalid: "bg-rose-500/15 text-rose-300 border-rose-500/30",
    rejected: "bg-rose-500/15 text-rose-300 border-rose-500/30",
    failed: "bg-rose-500/15 text-rose-300 border-rose-500/30",
    infected: "bg-rose-500/25 text-rose-200 border-rose-500/40",
  };

  const cls = styles[status] ?? "bg-white/[0.06] text-slate-300 border-white/10";
  const text = label ?? status.replaceAll("_", " ");

  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium capitalize tracking-tight ${cls}`}
    >
      {text}
    </span>
  );
}
