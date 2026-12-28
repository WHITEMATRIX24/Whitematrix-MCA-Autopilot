import { useState, type FormEvent } from "react";
import { Building2, X } from "lucide-react";
import { CIN_REGEX } from "@mca-autopilot/schemas";
import type { CreateCompanyInput } from "../../api/client.js";

interface AddCompanyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (payload: CreateCompanyInput) => Promise<void>;
}

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export function AddCompanyModal({ isOpen, onClose, onSubmit }: AddCompanyModalProps) {
  const [name, setName] = useState("");
  const [cin, setCin] = useState("");
  const [pan, setPan] = useState("");
  const [companyType, setCompanyType] = useState("Private Limited");
  const [incorporationDate, setIncorporationDate] = useState("");
  const [financialYearEnd, setFinancialYearEnd] = useState("03-31");
  const [registeredAddress, setRegisteredAddress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const normalizedCin = cin.trim().toUpperCase();
    const normalizedPan = pan.trim().toUpperCase();

    if (trimmedName.length < 2) {
      setError("Company name must be at least 2 characters.");
      return;
    }
    if (!CIN_REGEX.test(normalizedCin)) {
      setError("Enter a valid 21-character MCA CIN (e.g. U72900MH2020PTC000001).");
      return;
    }
    if (normalizedPan && !PAN_REGEX.test(normalizedPan)) {
      setError("Enter a valid 10-character PAN (e.g. AAACP0001A).");
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        name: trimmedName,
        cin: normalizedCin,
        pan: normalizedPan || undefined,
        companyType,
        incorporationDate: incorporationDate || undefined,
        financialYearEnd,
        registeredAddress: registeredAddress.trim() || undefined,
      });
      setName("");
      setCin("");
      setPan("");
      setIncorporationDate("");
      setRegisteredAddress("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to register company.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-company-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-4"
    >
      <div className="glass-panel w-full max-w-lg rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/15 text-teal-300 border border-teal-500/30">
              <Building2 className="h-4 w-4" />
            </div>
            <div>
              <h2 id="add-company-title" className="text-base font-semibold text-white">
                Register Client Company
              </h2>
              <p className="text-xs text-slate-400">
                Isolates documents, filings, and verified facts per company.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-4">
          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-200">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="new-company-name" className="block text-xs font-medium text-slate-300">
              Company Name *
            </label>
            <input
              id="new-company-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Acme Advisory Private Limited"
              className="mt-1 w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-teal-400/50 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="new-company-cin" className="block text-xs font-medium text-slate-300">
                CIN (21 Characters) *
              </label>
              <input
                id="new-company-cin"
                type="text"
                required
                maxLength={21}
                value={cin}
                onChange={(e) => setCin(e.target.value.toUpperCase())}
                placeholder="U72900MH2020PTC000001"
                className="mt-1 w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 font-mono-data text-sm uppercase text-white placeholder:text-slate-500 focus:border-teal-400/50 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="new-company-pan" className="block text-xs font-medium text-slate-300">
                PAN (Optional)
              </label>
              <input
                id="new-company-pan"
                type="text"
                maxLength={10}
                value={pan}
                onChange={(e) => setPan(e.target.value.toUpperCase())}
                placeholder="AAACP0001A"
                className="mt-1 w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 font-mono-data text-sm uppercase text-white placeholder:text-slate-500 focus:border-teal-400/50 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="new-company-type" className="block text-xs font-medium text-slate-300">
                Company Type
              </label>
              <select
                id="new-company-type"
                value={companyType}
                onChange={(e) => setCompanyType(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-2 text-sm text-white focus:border-teal-400/50 focus:outline-none"
              >
                <option value="Private Limited">Private Limited</option>
                <option value="Public Limited">Public Limited</option>
                <option value="One Person Company">One Person Company</option>
                <option value="LLP">LLP</option>
                <option value="Section 8 Company">Section 8 Company</option>
              </select>
            </div>

            <div>
              <label htmlFor="new-company-inc" className="block text-xs font-medium text-slate-300">
                Incorporation Date
              </label>
              <input
                id="new-company-inc"
                type="date"
                value={incorporationDate}
                onChange={(e) => setIncorporationDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-2 text-sm text-white focus:border-teal-400/50 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="new-company-fye" className="block text-xs font-medium text-slate-300">
                FY End (MM-DD)
              </label>
              <input
                id="new-company-fye"
                type="text"
                value={financialYearEnd}
                onChange={(e) => setFinancialYearEnd(e.target.value)}
                placeholder="03-31"
                className="mt-1 w-full rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-2 font-mono-data text-sm text-white focus:border-teal-400/50 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="new-company-addr" className="block text-xs font-medium text-slate-300">
              Registered Address (Optional)
            </label>
            <textarea
              id="new-company-addr"
              rows={2}
              value={registeredAddress}
              onChange={(e) => setRegisteredAddress(e.target.value)}
              placeholder="Registered office address..."
              className="mt-1 w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-teal-400/50 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/10 bg-white/[0.04] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.08]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
            >
              {submitting ? "Registering..." : "Save Company"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
