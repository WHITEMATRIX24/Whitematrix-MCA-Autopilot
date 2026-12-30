const TONES: Record<string, "ok" | "warn" | "bad" | "info"> = {
  valid: "ok", approved: "ok", verified: "ok", clean: "ok", selected: "ok",
  edited: "info", scanning: "info", processing: "info", ocr_completed: "info", extracting: "info",
  awaiting_review: "warn", uncertain: "warn", warning: "warn", conflict: "warn",
  conditional_required: "warn",
  missing: "bad", missing_mandatory: "bad", blocking_error: "bad", invalid: "bad", rejected: "bad", failed: "bad", infected: "bad", error: "bad",
};

/** Colour groups the statuses; the wording still says which one it is. */
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const text = status.replaceAll("_", " ");
  return <span className="tag" data-tone={TONES[status]}>{label ?? text.charAt(0).toUpperCase() + text.slice(1)}</span>;
}
