import { ArrowRight, CircleCheck, CircleSlash, Undo2 } from "lucide-react";
import type { CaQueueItem } from "../api/client.js";

export const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "Not recorded";

const waiting = (item: CaQueueItem) => item.status === "awaiting_ca_approval";
const GROUPS = [
  { title: "Ready to review", tone: "ok", icon: CircleCheck, empty: "Nothing is waiting for you.",
    match: (item: CaQueueItem) => waiting(item) && !item.blockers?.length },
  { title: "Blocked", tone: "bad", icon: CircleSlash, empty: "No submitted filing has a failed check.",
    match: (item: CaQueueItem) => waiting(item) && !!item.blockers?.length },
  { title: "Returned to the employee", tone: "warn", icon: Undo2, empty: "No filing is waiting for a correction.",
    match: (item: CaQueueItem) => item.status === "returned_for_correction" },
];

export function CaApprovalsPage({ queue, onOpen }: { queue: CaQueueItem[]; onOpen: (filingId: string) => void }) {
  return <div className="desk">
    <div className="heading"><div>
      <h1>Filings for approval</h1>
      <p className="muted">Open a filing to compare the submitted values with their source documents.</p>
    </div></div>
    {GROUPS.map(({ title, tone, icon: Icon, empty, match }) => {
      const items = queue.filter(match);
      return <section key={title} aria-label={title}>
        <h2 className="list-title" data-tone={tone}><Icon size={18} className="text-(--tone)"/> {title} <span>{items.length}</span></h2>
        <div className="ledger">
          {!items.length && <p className="muted p-5">{empty}</p>}
          {items.map((item) => <button key={item.filingId} className="file-row w-full text-left" aria-label={"Review "+item.companyName} onClick={() => onOpen(item.filingId)}>
            <div className="min-w-0 flex-1">
              <div>{item.companyName}</div>
              <small>AOC-4 for FY {item.financialYear}, submitted {day(item.employeeApprovedAt)} by {item.employeeEmail ?? "an employee"}</small>
              {item.status === "returned_for_correction"
                ? item.lastReturnRemarks && <small>Your comment: {item.lastReturnRemarks}</small>
                : item.blockers?.[0] && <small>{item.blockers[0]}</small>}
            </div>
            <ArrowRight size={17} className="shrink-0"/>
          </button>)}
        </div>
      </section>;
    })}
  </div>;
}
