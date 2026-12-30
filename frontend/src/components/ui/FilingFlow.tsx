import { Check } from "lucide-react";

const STEPS = ["Employee prepares", "Submitted to CA", "CA approves", "Snapshot saved"];

export function Flow({ steps, current, label }: { steps: string[]; current: number; label: string }) {
  return <ol className="flow" aria-label={label}>
    {steps.map((step, i) => <li key={step} aria-current={i === current ? "step" : undefined} data-done={i < current || undefined}>
      <i aria-hidden="true">{i < current ? <Check size={13}/> : i + 1}</i>{step}
      <span className="sr-only">{i < current ? ", done" : i === current ? ", current step" : ""}</span>
    </li>)}
  </ol>;
}

export function FilingFlow({ status }: { status: string }) {
  const current = status === "ready_for_filing" ? STEPS.length : status === "awaiting_ca_approval" ? 2 : 0;
  return <Flow steps={STEPS} current={current} label="Filing progress"/>;
}
