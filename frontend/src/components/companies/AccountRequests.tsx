import { useCallback, useEffect, useState } from "react";
import { approvePendingUser, listPendingUsers } from "../../api/client.js";

type Request = Awaited<ReturnType<typeof listPendingUsers>>[number];

/** Requests from the login page's Create Account. Shown to admins only, and only while something is waiting. */
export function AccountRequests({ token }: { token: string }) {
  const [requests, setRequests] = useState<Request[]>([]);
  const [verified, setVerified] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const load = useCallback(async () => {
    try { setRequests(await listPendingUsers(token)); }
    catch (err) { setMessage({ tone: "bad", text: err instanceof Error ? err.message : "Unable to load accounts." }); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  async function approve({ id, fullName }: Request) {
    setBusy(true); setMessage(null);
    try {
      await approvePendingUser(token, id);
      setVerified("");
      setMessage({ tone: "ok", text: `${fullName} can sign in now. Give them access to a company under Company profile.` });
      await load();
    } catch (err) { setMessage({ tone: "bad", text: err instanceof Error ? err.message : "Approval failed." }); }
    finally { setBusy(false); }
  }

  if (!requests.length && !message) return null;
  return <section className="ledger space-y-4 p-6 mt-5 max-w-3xl w-full" aria-label="Account requests">
    <h2>Account requests</h2>
    {message && <p role={message.tone === "bad" ? "alert" : "status"} className="note" data-tone={message.tone}>{message.text}</p>}
    {requests.map((request) => <div key={request.id} className="flex flex-wrap items-center gap-3 border-t border-(--edge) pt-4">
      <p className="flex-1 min-w-52"><strong>{request.fullName}</strong><br/><span className="muted">{request.email}</span></p>
      <label className="flex items-center gap-2"><input type="checkbox" name="verified" checked={verified === request.id}
        onChange={(e) => setVerified(e.target.checked ? request.id : "")}/>I confirmed this person works here</label>
      <button className="action small" disabled={busy || verified !== request.id} onClick={() => void approve(request)}>Approve account</button>
    </div>)}
  </section>;
}
