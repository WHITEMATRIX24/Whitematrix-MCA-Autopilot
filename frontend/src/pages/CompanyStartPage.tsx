import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowRight, Building2, CheckCircle2, Plus, Search, Trash2 } from "lucide-react";
import { CIN_REGEX, isFinancialYear } from "@mca-autopilot/schemas";
import {
  archiveCompany,
  createCompany,
  ensureFinancialYear,
  fetchCompanyMasterSummary,
  type CompanyMasterSummary,
  type MasterVersionSummary,
} from "../api/client.js";
import type { CompanyRecord } from "../types/workspace.js";

interface CompanyStartPageProps {
  companies: CompanyRecord[];
  selectedCompanyId: string;
  financialYear: string;
  token: string | null;
  onContinue: (companyId: string, financialYear: string, created?: CompanyRecord) => void;
  onCompanyRemoved?: (companyId: string) => void;
}

const SUGGESTED_YEARS = ["2025-26", "2024-25", "2026-27", "2023-24"];

function fyEndDate(fy: string): string | null {
  if (!isFinancialYear(fy)) return null;
  return `${Number(fy.slice(0, 4)) + 1}-03-31`;
}

function isEffectiveAt(row: MasterVersionSummary, targetDate: string): boolean {
  if (row.status !== "verified") return false;
  const start = row.effectiveFrom.slice(0, 10);
  const end = row.effectiveTo ? row.effectiveTo.slice(0, 10) : null;
  return start <= targetDate && (end === null || end >= targetDate);
}

export function CompanyStartPage({
  companies,
  selectedCompanyId,
  financialYear: initialYear,
  token,
  onContinue,
  onCompanyRemoved,
}: CompanyStartPageProps) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [mode, setMode] = useState<"existing" | "new">(
    companies.length > 0 ? "existing" : "new",
  );
  const [search, setSearch] = useState("");
  const [companyId, setCompanyId] = useState(selectedCompanyId || companies[0]?.id || "");
  const [newName, setNewName] = useState("");
  const [newCin, setNewCin] = useState("");
  const [year, setYear] = useState(initialYear || "2025-26");

  const [master, setMaster] = useState<CompanyMasterSummary | null>(null);
  const [loadingMaster, setLoadingMaster] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (mode !== "existing" || !companyId || !token) {
      setMaster(null);
      return;
    }
    let cancelled = false;
    setLoadingMaster(true);
    setError(null);
    fetchCompanyMasterSummary(token, companyId)
      .then((data) => {
        if (!cancelled) setMaster(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setMaster(null);
          setError(err instanceof Error ? err.message : "Failed to load company master.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMaster(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, companyId, token]);

  const filteredCompanies = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return companies;
    return companies.filter(
      (c) => c.name.toLowerCase().includes(q) || c.cin.toLowerCase().includes(q),
    );
  }, [companies, search]);

  const targetDate = fyEndDate(year);
  const effectiveVerified = useMemo(() => {
    if (!master || !targetDate) return { company: null, directors: [], auditors: [] };
    const verified = master.master.filter((m) => isEffectiveAt(m, targetDate));
    return {
      company: verified.find((m) => m.kind === "company") ?? null,
      directors: verified.filter((m) => m.kind === "director"),
      auditors: verified.filter((m) => m.kind === "auditor"),
    };
  }, [master, targetDate]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const normalizedYear = year.trim();
    if (!isFinancialYear(normalizedYear)) {
      setError("Enter a valid financial year in YYYY-YY format (e.g. 2025-26).");
      return;
    }

    if (mode === "existing") {
      if (!companyId) {
        setError("Select an existing company or switch to New company.");
        return;
      }
      setSubmitting(true);
      try {
        if (token && !master?.years.some((y) => y.label === normalizedYear)) {
          await ensureFinancialYear(token, companyId, normalizedYear);
        }
        onContinue(companyId, normalizedYear);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to continue.");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const trimmedName = newName.trim();
    const normalizedCin = newCin.trim().toUpperCase();
    if (trimmedName.length < 2) {
      setError("Enter the company name (at least 2 characters).");
      return;
    }
    if (!CIN_REGEX.test(normalizedCin)) {
      setError("Enter a valid 21-character MCA CIN (e.g. U72900MH2020PTC000001).");
      return;
    }
    if (!token) {
      setError("Sign in to register a new company.");
      return;
    }

    setSubmitting(true);
    try {
      const created = await createCompany(token, {
        name: trimmedName,
        cin: normalizedCin,
        companyType: "Private Limited",
        financialYearEnd: "03-31",
      });
      await ensureFinancialYear(token, created.id, normalizedYear);
      onContinue(created.id, normalizedYear, created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to register company.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="desk max-w-3xl space-y-6">
      <div className="heading">
        <div>
          <p className="today">AOC-4 Filing Preparation · Step 1</p>
          <h1>Select company and financial year</h1>
        </div>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 shadow-xs">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => { setMode("existing"); setError(null); }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 ${
              mode === "existing" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
            }`}
          >
            <Search size={14} /> Existing company
          </button>
          <button
            type="button"
            onClick={() => { setMode("new"); setError(null); }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 ${
              mode === "new" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
            }`}
          >
            <Plus size={14} /> New company
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
            {error}
          </div>
        )}

        {mode === "existing" ? (
          <div className="space-y-3">
            <label className="block text-sm font-medium text-slate-800">
              Search and select company
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by company name or CIN..."
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Company"
                value={companyId}
                onChange={(e) => {
                  setCompanyId(e.target.value);
                  setConfirmRemove(false);
                }}
                className="flex-1 min-w-[220px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {filteredCompanies.length === 0 ? (
                  <option value="">No matching companies</option>
                ) : (
                  filteredCompanies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.cin})
                    </option>
                  ))
                )}
              </select>
              {companyId && token && !confirmRemove && (
                <button
                  type="button"
                  onClick={() => setConfirmRemove(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 size={14} /> Remove company
                </button>
              )}
            </div>
            {confirmRemove && companyId && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                <span>
                  Archive and remove{" "}
                  <strong>
                    {companies.find((c) => c.id === companyId)?.name ?? "this company"}
                  </strong>{" "}
                  from active selection? (Audit history is preserved.)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={removing}
                    onClick={async () => {
                      if (!token) return;
                      setRemoving(true);
                      setError(null);
                      try {
                        await archiveCompany(token, companyId);
                        const removedId = companyId;
                        const next = companies.find((c) => c.id !== removedId)?.id ?? "";
                        setCompanyId(next);
                        setMaster(null);
                        setConfirmRemove(false);
                        if (!next) setMode("new");
                        onCompanyRemoved?.(removedId);
                      } catch (err) {
                        setError(
                          err instanceof Error ? err.message : "Failed to remove company.",
                        );
                      } finally {
                        setRemoving(false);
                      }
                    }}
                    className="rounded-md bg-rose-600 px-3 py-1 font-semibold text-white disabled:opacity-50"
                  >
                    {removing ? "Removing..." : "Confirm remove"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRemove(false)}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1 text-slate-700"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium text-slate-800">
              Company name *
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Enter registered company name"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-sm font-medium text-slate-800">
              CIN *
              <input
                type="text"
                required
                maxLength={21}
                value={newCin}
                onChange={(e) => setNewCin(e.target.value.toUpperCase())}
                placeholder="U00000XX0000PTC000000"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase"
              />
            </label>
          </div>
        )}

        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-slate-800" htmlFor="start-fy-input">
            Financial year *
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="start-fy-input"
              type="text"
              required
              value={year}
              onChange={(e) => setYear(e.target.value)}
              placeholder="2025-26"
              className="w-36 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
            {SUGGESTED_YEARS.map((fy) => (
              <button
                key={fy}
                type="button"
                onClick={() => setYear(fy)}
                className={`rounded-md border px-2.5 py-1.5 font-mono text-xs ${
                  year === fy
                    ? "border-teal-600 bg-teal-50 text-teal-800 font-semibold"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                }`}
              >
                {fy}
              </button>
            ))}
          </div>
        </div>

        {mode === "existing" && companyId && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <Building2 size={14} className="text-teal-700" />
                Verified master data effective for FY {year}
              </span>
              {loadingMaster && <span className="text-slate-500">Loading...</span>}
            </div>
            {!loadingMaster && master && (
              <div className="space-y-1.5 text-slate-700">
                <div>
                  <span className="font-medium">Company:</span>{" "}
                  {effectiveVerified.company
                    ? `${effectiveVerified.company.data.companyName} · ${effectiveVerified.company.data.registeredOffice}`
                    : `${master.name} (${master.cin}) — master profile pending verification`}
                </div>
                <div>
                  <span className="font-medium">Directors effective at year-end:</span>{" "}
                  {effectiveVerified.directors.length === 0
                    ? "None verified for this period"
                    : effectiveVerified.directors
                        .map((d) => `${d.data.directorName} (DIN ${d.data.din})`)
                        .join(", ")}
                </div>
                <div>
                  <span className="font-medium">Auditors effective at year-end:</span>{" "}
                  {effectiveVerified.auditors.length === 0
                    ? "None verified for this period"
                    : effectiveVerified.auditors
                        .map((a) => `${a.data.auditorName} (FRN ${a.data.auditorFrn})`)
                        .join(", ")}
                </div>
                <p className="inline-flex items-center gap-1 pt-1 text-[11px] text-slate-500">
                  <CheckCircle2 size={12} className="text-teal-700" />
                  Previous-year financial figures and expired appointments are never carried forward automatically.
                </p>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={submitting}
            className="action inline-flex items-center gap-2"
          >
            {submitting ? "Preparing..." : "Continue"}
            <ArrowRight size={16} />
          </button>
        </div>
      </form>
    </div>
  );
}
