import { useCallback, useEffect, useState } from "react";
import { ClipboardCheck, History } from "lucide-react";
import { fetchCaQueue, SAMPLE_TOKEN, type CaQueueItem } from "../api/client.js";
import { PageTransition } from "../components/layout/PageTransition.js";
import { Sidebar, type NavGroup } from "../components/layout/Sidebar.js";
import { Account, ThemeSwitch } from "../components/layout/Topbar.js";
import type { Session } from "../routes.js";
import { CaApprovalsPage } from "./CaApprovalsPage.js";
import { CaFilingPage } from "./CaFilingPage.js";
import { CaHistoryPage } from "./CaHistoryPage.js";

const NAV: NavGroup<"approvals" | "history">[] = [{
  group: "Approvals",
  items: [
    { id: "approvals", label: "Approval dashboard", short: "Approvals", icon: ClipboardCheck },
    { id: "history", label: "Approval history", short: "History", icon: History },
  ],
}];

interface CaWorkspaceProps {
  session: Session;
  path: string;
  go: (path: string) => void;
  light: boolean;
  toggleLight: () => void;
  onSignOut: () => void;
}

export function CaWorkspace({ session, path, go, light, toggleLight, onSignOut }: CaWorkspaceProps) {
  const token = session.accessToken;
  const [, , page, filingId] = path.split("/");
  const [queue, setQueue] = useState<CaQueueItem[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setQueue(await fetchCaQueue(token));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load submitted filings.");
    }
  }, [token]);
  // Re-read on every page change so a new submission or decision is always in the list.
  useEffect(() => { void load(); }, [load, path]);

  const filing = filingId ? queue?.find((item) => item.filingId === filingId) : undefined;
  return (
    <div data-theme={light ? "light" : "dark"} className="workspace flex h-dvh overflow-hidden">
      <Sidebar label="CA workspace" groups={NAV} active={page === "history" ? "history" : "approvals"}
        onNavigate={(id) => go(`/ca/${id}`)} home={() => go("/ca/approvals")} />
      <div className="flex flex-1 flex-col min-w-0 min-h-0">
        <header className="bar">
          <strong className="truncate">CA approvals</strong>
          <div className="ml-auto flex items-center gap-4">
            {token === SAMPLE_TOKEN && <span className="demo-tag">Sample data</span>}
            <ThemeSwitch light={light} toggle={toggleLight} />
            <Account name={session.name} onSignOut={onSignOut} />
          </div>
        </header>
        <PageTransition page={path} order={filingId ? 1 : page === "history" ? 2 : 0}>
          {error && <div role="alert" className="note mb-4" data-tone="bad">
            <p>{error}</p><button className="quiet small" onClick={() => void load()}>Try again</button>
          </div>}
          {!queue ? !error && <p role="status" className="muted">Loading filings…</p>
            : page === "history" ? <CaHistoryPage queue={queue} token={token} />
            : !filingId ? <CaApprovalsPage queue={queue} onOpen={(id) => go(`/ca/approvals/${id}`)} />
            : filing ? <CaFilingPage key={filingId} item={filing} token={token} onChanged={load} onBack={() => go("/ca/approvals")} onHistory={() => go("/ca/history")} />
            : <section className="ledger p-6">
                <h1>Filing not found</h1>
                <p className="muted mb-4">It may have been withdrawn, or the link may be wrong.</p>
                <button className="action" onClick={() => go("/ca/approvals")}>Back to approvals</button>
              </section>}
        </PageTransition>
      </div>
    </div>
  );
}
