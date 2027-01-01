import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowRight, Building2, Plus, Search, Trash2 } from "lucide-react";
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
  canRemove?: boolean;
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
  canRemove = true,
}: CompanyStartPageProps) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  // Companies can arrive after this page opens, so follow them until the user picks.
  const [chosenMode, setMode] = useState<"existing" | "new" | null>(null);
  const mode = chosenMode ?? (companies.length > 0 ? "existing" : "new");
  const [search, setSearch] = useState("");
  const [chosenCompany, setCompanyId] = useState("");
  const companyId = chosenCompany || selectedCompanyId || companies[0]?.id || "";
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
    <div className="desk max-w-3xl">
      <div className="heading">
        <div>
          <h1>Select company and financial year</h1>
          <p className="muted">Step 1 of the AOC-4 filing.</p>
        </div>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="ledger space-y-5 p-6">
        <div className="segmented" role="group" aria-label="Company type">
          <button type="button" aria-pressed={mode === "existing"} onClick={() => { setMode("existing"); setError(null); }}>
            <Search size={15} /> Existing company
          </button>
          <button type="button" aria-pressed={mode === "new"} onClick={() => { setMode("new"); setError(null); }}>
            <Plus size={15} /> New company
          </button>
        </div>

        {error && <p role="alert" className="note" data-tone="bad">{error}</p>}

        {mode === "existing" ? (
          <div className="space-y-4">
            {companies.length > 5 && <div className="search">
              <Search size={16} />
              <input type="text" aria-label="Search companies" value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by company name or CIN" />
            </div>}
            <div className="flex flex-wrap items-end gap-3">
              <label className="field min-w-[220px] flex-1">Company
                <select
                  value={companyId}
                  onChange={(e) => {
                    setCompanyId(e.target.value);
                    setConfirmRemove(false);
                  }}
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
              </label>
              {canRemove && companyId && token && !confirmRemove && (
                <button type="button" className="quiet" onClick={() => setConfirmRemove(true)}>
                  <Trash2 size={15} /> Remove
                </button>
              )}
            </div>
            {confirmRemove && companyId && (
              <div className="note" data-tone="bad">
                <p>
                  Remove <strong>{companies.find((c) => c.id === companyId)?.name ?? "this company"}</strong> for
                  everyone? Its records are kept, and adding the same CIN again brings it back.
                </p>
                <button type="button" className="quiet small" onClick={() => setConfirmRemove(false)}>Cancel</button>
                <button
                  type="button"
                  className="action small"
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
                      setError(err instanceof Error ? err.message : "Failed to remove company.");
                    } finally {
                      setRemoving(false);
                    }
                  }}
                >
                  {removing ? "Removing…" : "Remove company"}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="field">Company name
              <input type="text" required value={newName} onChange={(e) => setNewName(e.target.value)}
                placeholder="Registered company name" />
            </label>
            <label className="field">CIN
              <input type="text" required maxLength={21} value={newCin} onChange={(e) => setNewCin(e.target.value.toUpperCase())}
                placeholder="U00000XX0000PTC000000" />
            </label>
          </div>
        )}

        <div className="field">
          <label htmlFor="start-fy-input">Financial year</label>
          <div className="flex flex-wrap items-center gap-2">
            <input id="start-fy-input" className="w-32" type="text" required value={year}
              onChange={(e) => setYear(e.target.value)} placeholder="2025-26" />
            {SUGGESTED_YEARS.map((fy) => (
              <button key={fy} type="button" className="chip" aria-pressed={year === fy} onClick={() => setYear(fy)}>{fy}</button>
            ))}
          </div>
        </div>

        {mode === "existing" && companyId && (
          <section className="border-t border-(--edge) pt-5">
            <h2 className="flex items-center gap-2"><Building2 size={17} /> Verified for FY {year}</h2>
            {loadingMaster && <p role="status" className="muted">Loading company profile…</p>}
            {!loadingMaster && master && (
              <>
                <dl className="snapshot single">
                  <div><dt>Company</dt><dd>{effectiveVerified.company
                    ? `${effectiveVerified.company.data.companyName}, ${effectiveVerified.company.data.registeredOffice}`
                    : "Profile not verified yet"}</dd></div>
                  <div><dt>Directors at year end</dt><dd>{effectiveVerified.directors.length === 0
                    ? "None verified for this period"
                    : effectiveVerified.directors.map((d) => `${d.data.directorName} (DIN ${d.data.din})`).join(", ")}</dd></div>
                  <div><dt>Auditors at year end</dt><dd>{effectiveVerified.auditors.length === 0
                    ? "None verified for this period"
                    : effectiveVerified.auditors.map((a) => `${a.data.auditorName} (FRN ${a.data.auditorFrn})`).join(", ")}</dd></div>
                </dl>
                <p className="muted">Last year's figures and expired appointments are never carried forward automatically.</p>
              </>
            )}
          </section>
        )}

        <div className="flex justify-end">
          <button type="submit" disabled={submitting} className="action">
            {submitting ? "Preparing…" : "Continue"} <ArrowRight size={16} />
          </button>
        </div>
      </form>
    </div>
  );
}
