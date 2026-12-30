import { useEffect, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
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

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (isOpen) dialog.current?.showModal(); }, [isOpen]);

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
    <dialog ref={dialog} className="remove-dialog add-company" aria-labelledby="add-company-title"
      onCancel={(e) => { if (submitting) e.preventDefault(); }} onClose={onClose}>
      <div className="mb-5 flex items-start justify-between gap-3">
        <div>
          <h2 id="add-company-title">Add a client company</h2>
          <p className="muted">Its documents, filings and saved details are kept separate.</p>
        </div>
        <button type="button" className="icon-button" aria-label="Close" disabled={submitting} onClick={() => dialog.current?.close()}><X size={18} /></button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {error && <p role="alert" className="note" data-tone="bad">{error}</p>}
        <label className="field">Company name
          <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Advisory Private Limited" />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="field">CIN
            <input type="text" required maxLength={21} value={cin} onChange={(e) => setCin(e.target.value.toUpperCase())} placeholder="U72900MH2020PTC000001" />
          </label>
          <label className="field">PAN (optional)
            <input type="text" maxLength={10} value={pan} onChange={(e) => setPan(e.target.value.toUpperCase())} placeholder="AAACP0001A" />
          </label>
          <label className="field">Company type
            <select value={companyType} onChange={(e) => setCompanyType(e.target.value)}>
              {["Private Limited", "Public Limited", "One Person Company", "LLP", "Section 8 Company"].map((type) => <option key={type}>{type}</option>)}
            </select>
          </label>
          <label className="field">Incorporation date (optional)
            <input type="date" value={incorporationDate} onChange={(e) => setIncorporationDate(e.target.value)} />
          </label>
        </div>
        <label className="field">Financial year end (MM-DD)
          <input className="w-32" type="text" value={financialYearEnd} onChange={(e) => setFinancialYearEnd(e.target.value)} placeholder="03-31" />
        </label>
        <label className="field">Registered address (optional)
          <textarea rows={2} value={registeredAddress} onChange={(e) => setRegisteredAddress(e.target.value)} />
        </label>
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" className="quiet" disabled={submitting} onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className="action" disabled={submitting}>{submitting ? "Saving…" : "Save company"}</button>
        </div>
      </form>
    </dialog>
  );
}
