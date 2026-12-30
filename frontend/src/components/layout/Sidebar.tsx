import { Layers3, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useRef } from "react";

export interface NavGroup<Id extends string> {
  group: string;
  items: Array<{ id: Id; label: string; short: string; icon: LucideIcon }>;
}

interface SidebarProps<Id extends string> {
  label: string;
  groups: NavGroup<Id>[];
  active: Id;
  onNavigate: (id: Id) => void;
  home: () => void;
  badges?: Partial<Record<Id, number>>;
}

export function Sidebar<Id extends string>({ label, groups, active, onNavigate, home, badges }: SidebarProps<Id>) {
  const nav = useRef<HTMLElement>(null);
  // On a phone the menu scrolls sideways, so bring the current page's tab into view.
  useEffect(() => {
    nav.current?.querySelector("[aria-current]")?.scrollIntoView?.({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [active]);
  return <aside className="navigation">
    <button className="brand-link" aria-label="MCA Autopilot home" onClick={home}>
      <span><Layers3 size={26}/></span><strong>MCA Autopilot</strong>
    </button>
    <nav ref={nav} aria-label={label}>
      {groups.map(({ group, items }) => <div key={group} role="group" aria-label={group}>
        {items.map(({ id, label, short, icon: Icon }) => {
          const badge = badges?.[id] ?? 0;
          return <button key={id} aria-label={badge ? `${label}, ${badge} to review` : label} title={label} aria-current={active === id ? "page" : undefined}
            onClick={()=>onNavigate(id)}>
            {active === id && <motion.i className="nav-pill" layoutId="nav-pill" aria-hidden="true"
              transition={{ type: "spring", stiffness: 420, damping: 38 }}/>}
            <Icon size={20} strokeWidth={1.8}/><span data-short={short}>{label}</span>
            {badge > 0 && <small>{badge}</small>}
          </button>;
        })}
      </div>)}
    </nav>
  </aside>;
}
