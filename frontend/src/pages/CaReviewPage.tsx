import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, RefreshCw, ShieldCheck, Undo2 } from "lucide-react";

const API_BASE =
  (import.meta as unknown as { env?: { VITE_API_BASE?: string } }).env?.VITE_API_BASE ??
  "http://localhost:4000/api/v1";

interface QueueItem {
  filingId: string;
  companyId: string;
  companyName: string;
  companyCin: string;
  financialYear: string;
  status: string;
  datasetRevision: number;
  datasetHash: string | null;
  employeeEmail: string | null;
  employeeApprovedAt: string | null;
  caApprovedAt: string | null;
  lastReturnRemarks: string | null;
}

interface CaReviewDetail {
  filingId: string;
  status: string;
  latestRevision: number;
  employeeApproval: {
    id: string;
    revision: number;
    snapshot: {
      companyName?: string;
      companyCin?: string;
      financialYear?: string;
      datasetHash?: string;
      actorEmail?: string;
      approvedAt?: string;
      notes?: string;
      fields?: Array<{
        id: number;
        section: string;
        label: string;
        status: string;
        selectedValue: string | null;
        warnings: string[];
        candidates: Array<{ sourceLocation: string; value: string | null; method: string }>;
      }>;
      corrections?: Array<{ fieldKey: string; verifiedValue: string | null }>;
      validationSummary?: Record<string, number>;
      validationIssues?: Array<{ ruleId: string; severity: string; reason: string }>;
    };
  } | null;
  caApproval: { id: string; revision: number; createdAt: string } | null;
  latestReturn: { snapshot: { remarks?: string } } | null;
}

interface CaReviewPageProps {
  token: string | null;
  userRole: string;
}

export function CaReviewPage({ token, userRole }: CaReviewPageProps) {
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [selected, setSelected] = useState<QueueItem | null>(null);
  const [detail, setDetail] = useState<CaReviewDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmFinal, setConfirmFinal] = useState(false);
  const [returnRemarks, setReturnRemarks] = useState("");
  const [busy, setBusy] = useState(false);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});

  const isCa = userRole === "ca_partner" || userRole === "admin";

  const loadQueue = useCallback(async () => {
    if (!token || !isCa) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/ca-review/queue`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`Failed to load CA queue (${res.status})`);
      const data = (await res.json()) as { queue: QueueItem[] };
      setQueue(data.queue);
      if (!selected && data.queue.length > 0) setSelected(data.queue[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load CA queue.");
    } finally {
      setLoading(false);
    }
  }, [token, isCa, selected]);

  const loadDetail = useCallback(async (item: QueueItem) => {
    if (!token || !isCa) return;
    setError(null);
    try {
      const res = await fetch(
        `${API_BASE}/companies/${item.companyId}/ca-review?${new URLSearchParams({ financialYear: item.financialYear })}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!res.ok) throw new Error(`Failed to load filing snapshot (${res.status})`);
      setDetail((await res.json()) as CaReviewDetail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load filing snapshot.");
    }
  }, [token, isCa]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    if (selected) void loadDetail(selected);
  }, [selected, loadDetail]);

  const sections = useMemo(() => {
    const map = new Map<string, NonNullable<CaReviewDetail["employeeApproval"]>["snapshot"]["fields"]>();
    for (const f of detail?.employeeApproval?.snapshot.fields ?? []) {
      const list = map.get(f.section) ?? [];
      list.push(f);
      map.set(f.section, list);
    }
    return [...map.entries()];
  }, [detail]);

  async function handleFinalApprove() {
    if (!token || !selected || !detail || !confirmFinal) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${API_BASE}/companies/${selected.companyId}/ca-final-approve-all`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          financialYear: selected.financialYear,
          expectedRevision: detail.latestRevision,
          datasetConfirmed: true,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; approval?: { datasetHash?: string } };
      if (!res.ok) throw new Error(body.error ?? `Final approval rejected (${res.status})`);
      setNotice(`Filing locked as ready_for_filing (hash ${body.approval?.datasetHash?.slice(0, 12)}...).`);
      setConfirmFinal(false);
      await loadQueue();
      await loadDetail(selected);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Final approval failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReturn() {
    if (!token || !selected || returnRemarks.trim().length < 5) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${API_BASE}/companies/${selected.companyId}/ca-return-for-correction`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          financialYear: selected.financialYear,
          remarks: returnRemarks.trim(),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? `Return failed (${res.status})`);
      setNotice("Returned to employee for correction. Previous employee approval invalidated.");
      setReturnRemarks("");
      await loadQueue();
      await loadDetail(selected);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Return failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!isCa) {
    return (
      <section className="ledger p-6">
        <h2 className="text-lg font-semibold">CA / Super Admin Final Approval</h2>
        <p className="muted mt-2 text-sm">
          Restricted access. Only an authenticated CA / Super Admin (distinct from the submitting employee) may perform final batch approval.
        </p>
      </section>
    );
  }

  const snap = detail?.employeeApproval?.snapshot;

  return (
    <div className="space-y-5">
      <section className="ledger p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold inline-flex items-center gap-2">
            <ShieldCheck size={20} className="text-teal-500" /> CA / Super Admin Review Queue
          </h1>
          <p className="muted text-sm mt-1">
            Review the exact immutable dataset approved by the employee. Final approval locks the filing as <code>ready_for_filing</code>.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadQueue()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm"
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh Queue
        </button>
      </section>

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-3 text-sm text-teal-700 dark:text-teal-300">
          {notice}
        </div>
      )}

      {queue.length === 0 ? (
        <section className="ledger p-6 text-sm muted">
          No filings currently awaiting CA review. Once an employee clicks <strong>Approve All &amp; Forward to CA</strong>, the filing appears here.
        </section>
      ) : (
        <div className="grid lg:grid-cols-3 gap-5">
          {/* Queue List */}
          <aside className="ledger p-4 space-y-2 h-fit">
            <h2 className="text-sm font-semibold">Filings ({queue.length})</h2>
            {queue.map((item) => (
              <button
                key={item.filingId}
                type="button"
                onClick={() => setSelected(item)}
                className={`w-full text-left rounded-lg border p-3 text-xs space-y-1 ${selected?.filingId === item.filingId ? "border-teal-500 bg-teal-500/10" : ""}`}
              >
                <div className="font-semibold text-sm">{item.companyName}</div>
                <div className="muted">CIN: {item.companyCin} · FY {item.financialYear}</div>
                <div className="flex justify-between">
                  <span>{item.status.replaceAll("_", " ")}</span>
                  <span>Rev #{item.datasetRevision}</span>
                </div>
              </button>
            ))}
          </aside>

          {/* Immutable Snapshot Review */}
          <section className="lg:col-span-2 space-y-4">
            {selected && detail && snap && (
              <>
                <div className="ledger p-5 space-y-2 text-xs">
                  <div className="flex flex-wrap justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold">{snap.companyName ?? selected.companyName}</h2>
                      <p className="muted">CIN {snap.companyCin} · FY {snap.financialYear}</p>
                    </div>
                    <span className="rounded-full bg-teal-500/15 px-3 py-1 font-medium text-teal-700 dark:text-teal-300 h-fit">
                      {detail.status.replaceAll("_", " ")}
                    </span>
                  </div>
                  <p>
                    Employee approved by <strong>{snap.actorEmail ?? "unknown"}</strong> on{" "}
                    {snap.approvedAt ? new Date(snap.approvedAt).toLocaleString() : "—"} (Rev #{detail.employeeApproval?.revision})
                  </p>
                  <p className="muted">
                    Immutable SHA-256 dataset hash: <code>{snap.datasetHash?.slice(0, 24)}…</code>
                  </p>
                  {snap.notes && <p>Employee notes: <em>{snap.notes}</em></p>}
                  <p>Corrections recorded: <strong>{snap.corrections?.length ?? 0}</strong></p>
                </div>

                {/* 14-Section Immutable Dataset */}
                <div className="space-y-2">
                  {sections.map(([sectionName, sectionFields]) => {
                    const isOpen = openSections[sectionName] ?? false;
                    return (
                      <div key={sectionName} className="ledger overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setOpenSections((prev) => ({ ...prev, [sectionName]: !isOpen }))}
                          className="w-full flex justify-between px-4 py-2.5 text-xs font-medium"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            {sectionName}
                          </span>
                          <span className="muted">{sectionFields?.length ?? 0} fields</span>
                        </button>
                        {isOpen && (
                          <div className="border-t divide-y text-xs">
                            {sectionFields?.map((f) => (
                              <div key={f.id} className="p-2.5 flex flex-wrap justify-between gap-2">
                                <div>
                                  <span className="muted mr-1.5">#{f.id}</span>
                                  <strong>{f.label}</strong>
                                  {f.candidates[0] && (
                                    <div className="muted">
                                      Source: {f.candidates[0].sourceLocation} ({f.candidates[0].method})
                                    </div>
                                  )}
                                </div>
                                <div className="text-right">
                                  <div>{f.selectedValue ?? <span className="muted">—</span>}</div>
                                  <div className="muted">{f.status.replaceAll("_", " ")}</div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Two Primary Actions */}
                <div className="ledger p-5 space-y-4 border-t-2 border-teal-500/40">
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={confirmFinal}
                        onChange={(e) => setConfirmFinal(e.target.checked)}
                      />
                      I confirm final CA review of this immutable employee-approved dataset (Rev #{detail.latestRevision}).
                    </label>
                    <button
                      type="button"
                      disabled={!confirmFinal || busy || detail.status !== "awaiting_ca_approval"}
                      onClick={() => void handleFinalApprove()}
                      className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
                    >
                      <CheckCircle2 size={16} />
                      {detail.status === "ready_for_filing" ? "Ready for Filing (Locked)" : "Final Approve All"}
                    </button>
                  </div>

                  <div className="border-t pt-4 space-y-2">
                    <label className="block text-xs font-medium">Return for Correction (mandatory remarks)</label>
                    <textarea
                      value={returnRemarks}
                      onChange={(e) => setReturnRemarks(e.target.value)}
                      placeholder="Explain required corrections for the employee..."
                      rows={2}
                      className="w-full rounded-lg border bg-transparent p-2 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy || returnRemarks.trim().length < 5}
                      onClick={() => void handleReturn()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-orange-500/50 px-4 py-2 text-xs font-semibold text-orange-700 dark:text-orange-300 disabled:opacity-40"
                    >
                      <Undo2 size={14} /> Return for Correction
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
