import { BadgeCheck, Building2, ClipboardCheck, FileSearch, FolderOpen, House, Layers3, ListChecks, ShieldCheck } from "lucide-react";
import type { AppScreen } from "../../types/workspace.js";

interface SidebarProps {
  activeScreen: AppScreen;
  onNavigate: (screen: AppScreen) => void;
  awaitingReviewCount: number;
}

const items = [
  { id: "select", label: "Select company", icon: Building2 },
  { id: "dashboard", label: "Overview", icon: House },
  { id: "master", label: "Company profile", icon: BadgeCheck },
  { id: "documents", label: "Upload documents", icon: FolderOpen },
  { id: "extraction", label: "Check details", icon: FileSearch },
  { id: "employee_review", label: "Review & approve", icon: ClipboardCheck },
  { id: "ca_review", label: "CA final approval", icon: ShieldCheck },
  { id: "coverage", label: "564-field coverage", icon: ListChecks },
  { id: "facts", label: "Saved company details", icon: BadgeCheck },
] as const;

export function Sidebar({ activeScreen, onNavigate, awaitingReviewCount }: SidebarProps) {
  return <aside className="navigation">
    <button className="brand-link" aria-label="MCA Autopilot home" onClick={()=>onNavigate("dashboard")}>
      <span><Layers3 size={26}/></span><strong>MCA Autopilot</strong>
    </button>
    <nav aria-label="Primary navigation">
      {items.map(({ id, label, icon: Icon }) =>
        <button key={id} aria-label={label} aria-current={activeScreen === id ? "page" : undefined}
          onClick={()=>onNavigate(id)}>
          <Icon size={20} strokeWidth={1.8}/><span>{label}</span>
          {id==="extraction" && awaitingReviewCount>0 && <small>{awaitingReviewCount}</small>}
        </button>
      )}
    </nav>
  </aside>;
}
