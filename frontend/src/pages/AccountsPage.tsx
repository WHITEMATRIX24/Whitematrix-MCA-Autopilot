import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { UserPlus } from "lucide-react";
import { approveAccount, createAccount, listAccounts, setAccountActive, setAccountPassword, type AccountRecord } from "../api/client.js";
import { StatusBadge } from "../components/ui/StatusBadge.js";

const ROLES = [
  ["ca_associate", "Employee"],
  ["ca_partner", "CA"],
  ["admin", "Administrator"],
] as const;
const roleName = (role: string) => ROLES.find(([id]) => id === role)?.[1] ?? "Reviewer";

type Dialog = { kind: "add" } | { kind: "password" | "block"; account: AccountRecord };

/** Administrators only: answers requests from the login page, adds people, and resets or blocks accounts. */
export function AccountsPage({ token, email, onWaiting }: { token: string; email: string; onWaiting: (count: number) => void }) {
  const [accounts, setAccounts] = useState<AccountRecord[] | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [verified, setVerified] = useState<Record<string, boolean>>({});
  const [roles, setRoles] = useState<Record<string, string>>({});
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [dialogError, setDialogError] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDialogElement>(null);

  const load = useCallback(async () => {
    try {
      const all = await listAccounts(token);
      setAccounts(all);
      onWaiting(all.filter((a) => a.waiting).length);
    } catch (err) { setMessage({ tone: "bad", text: err instanceof Error ? err.message : "Unable to load accounts." }); }
  }, [token, onWaiting]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (dialog) box.current?.showModal(); }, [dialog]);

  /** Runs one change, then shows the list as the server has it. Returns what went wrong, if anything. */
  async function save(change: () => Promise<unknown>, done: string) {
    setBusy(true); setMessage(null);
    try {
      await change();
      setMessage({ tone: "ok", text: done });
      await load();
      return "";
    } catch (err) { return err instanceof Error ? err.message : "No change was made."; }
    finally { setBusy(false); }
  }
  async function fromPage(change: () => Promise<unknown>, done: string) {
    const failure = await save(change, done);
    if (failure) setMessage({ tone: "bad", text: failure });
  }
  const show = (next: Dialog) => { setDialogError(""); setDialog(next); };

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!dialog) return;
    const form = new FormData(e.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    if (dialog.kind !== "block") {
      if (text("newPassword").length < 12) return setDialogError("Use a password of at least 12 characters.");
      if (text("newPassword") !== text("repeatPassword")) return setDialogError("The two passwords do not match.");
    }
    const failure = dialog.kind === "add"
      ? await save(() => createAccount(token, { fullName: text("newName"), email: text("newEmail"), role: text("newRole"), password: text("newPassword") }),
        `${text("newName").trim()} can sign in now. Give them access to a company under Company profile.`)
      : dialog.kind === "password"
        ? await save(() => setAccountPassword(token, dialog.account.id, text("newPassword")), `${dialog.account.fullName} has a new password. Their open sessions have ended.`)
        : await save(() => setAccountActive(token, dialog.account.id, false), `${dialog.account.fullName} can no longer sign in.`);
    if (failure) setDialogError(failure); else box.current?.close();
  }

  const waiting = accounts?.filter((a) => a.waiting) ?? [];
  const people = accounts?.filter((a) => !a.waiting) ?? [];
  const title = dialog?.kind === "add" ? "Add an account" : dialog?.kind === "password" ? `New password for ${dialog.account.fullName}` : `Block ${dialog?.account.fullName}?`;

  return <div className="desk">
    <div className="heading">
      <div>
        <h1>Accounts</h1>
        <p className="muted">Who can sign in, and what they can do.</p>
      </div>
      <button className="action" onClick={() => show({ kind: "add" })}><UserPlus size={16}/> Add account</button>
    </div>
    {message && <p role={message.tone === "bad" ? "alert" : "status"} className="note mb-4" data-tone={message.tone}>{message.text}</p>}

    {waiting.length > 0 && <section className="ledger p-6 mb-5" aria-label="Account requests">
      <h2>Waiting for your approval</h2>
      <p className="muted">These people used Create Account on the login page.</p>
      {waiting.map((a) => <div key={a.id} className="flex flex-wrap items-center gap-3 border-t border-(--edge) pt-4 mt-4">
        <p className="flex-1 min-w-52"><strong>{a.fullName}</strong><br/><span className="muted break-all">{a.email}</span></p>
        <select aria-label={`What ${a.fullName} does`} value={roles[a.id] ?? a.role} onChange={(e) => setRoles({ ...roles, [a.id]: e.target.value })}>
          {ROLES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <label className="flex items-center gap-2"><input type="checkbox" name="verified" checked={verified[a.id] ?? false}
          onChange={(e) => setVerified({ ...verified, [a.id]: e.target.checked })}/>I confirmed who this is</label>
        <button className="action small" disabled={busy || !verified[a.id]}
          onClick={() => void fromPage(() => approveAccount(token, a.id, roles[a.id] ?? a.role), `${a.fullName} can sign in now. Give them access to a company under Company profile.`)}>Approve</button>
        <button className="quiet small" disabled={busy}
          onClick={() => void fromPage(() => setAccountActive(token, a.id, false), `${a.fullName}'s request was declined.`)}>Decline</button>
      </div>)}
    </section>}

    <section className="ledger p-6" aria-label="People">
      <h2>People</h2>
      {!accounts && !message && <p className="muted">Loading accounts…</p>}
      {people.map((a) => <div key={a.id} className="flex flex-wrap items-center gap-3 border-t border-(--edge) pt-4 mt-4">
        <p className="flex-1 min-w-52"><strong>{a.fullName}</strong>{a.email === email && <span className="muted"> (you)</span>}<br/><span className="muted break-all">{a.email}</span></p>
        <span className="w-28">{roleName(a.role)}</span>
        <StatusBadge status={a.isActive ? "approved" : "rejected"} label={a.isActive ? "Active" : "Blocked"}/>
        <button className="quiet small" disabled={busy} aria-label={`Set a new password for ${a.fullName}`} onClick={() => show({ kind: "password", account: a })}>New password</button>
        {a.email !== email && (a.isActive
          ? <button className="quiet small danger" disabled={busy} aria-label={`Block ${a.fullName}`} onClick={() => show({ kind: "block", account: a })}>Block</button>
          : <button className="quiet small" disabled={busy} aria-label={`Unblock ${a.fullName}`}
              onClick={() => void fromPage(() => setAccountActive(token, a.id, true), `${a.fullName} can sign in again.`)}>Unblock</button>)}
      </div>)}
    </section>

    {dialog && <dialog ref={box} className="remove-dialog" aria-labelledby="account-dialog-title"
      onCancel={(e) => { if (busy) e.preventDefault(); }} onClose={() => setDialog(null)}>
      <h2 id="account-dialog-title">{title}</h2>
      <form className="space-y-4 mt-4" onSubmit={(e) => void submit(e)}>
        {dialogError && <p role="alert" className="note" data-tone="bad">{dialogError}</p>}
        {dialog.kind === "add" && <>
          <label className="field">Full name<input name="newName" required maxLength={255} autoComplete="off"/></label>
          <label className="field">Work email<input name="newEmail" type="email" required maxLength={255} autoComplete="off"/></label>
          <label className="field">What they do
            <select name="newRole" defaultValue="ca_associate">
              <option value="ca_associate">Employee: prepares filings</option>
              <option value="ca_partner">CA: prepares and approves filings</option>
              <option value="admin">Administrator: also manages accounts</option>
            </select>
          </label>
        </>}
        {dialog.kind === "block"
          ? <p>They are signed out at once and can't sign in until you unblock them. Their work and history stay.</p>
          : <>
            <label className="field">Password<input name="newPassword" type="password" required autoComplete="new-password"/></label>
            <label className="field">Repeat password<input name="repeatPassword" type="password" required autoComplete="new-password"/></label>
            <p className="muted">At least 12 characters. Tell them in person, not by email or chat.{dialog.kind === "password" && dialog.account.email === email && " You will need to sign in again."}</p>
          </>}
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" className="quiet" disabled={busy} onClick={() => box.current?.close()}>Cancel</button>
          <button type="submit" className={dialog.kind === "block" ? "quiet danger" : "action"} disabled={busy}>
            {busy ? "Saving…" : dialog.kind === "add" ? "Create account" : dialog.kind === "password" ? "Set password" : "Block"}</button>
        </div>
      </form>
    </dialog>}
  </div>;
}
