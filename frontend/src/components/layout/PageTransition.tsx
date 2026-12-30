import { useEffect, useRef, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";

const EASE = [0.22, 1, 0.36, 1] as const;
const page = {
  enter: (direction: number) => ({ opacity: 0, y: direction * 18 }),
  shown: { opacity: 1, y: 0, transition: { duration: 0.32, ease: EASE } },
  leave: (direction: number) => ({ opacity: 0, y: direction * -10, transition: { duration: 0.13, ease: "easeIn" as const } }),
};

/** Moves up to a later page and down to an earlier one, matching the menu. */
export function PageTransition({ page: key, order, children }: { page: string; order: number; children: ReactNode }) {
  const scroller = useRef<HTMLElement>(null);
  const previous = useRef({ order, direction: 1 });
  if (previous.current.order !== order)
    previous.current = { order, direction: order > previous.current.order ? 1 : -1 };
  const { direction } = previous.current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    // Keyboard and screen reader users continue from the new page, not the old one.
    scroller.current?.focus({ preventScroll: true });
  }, [key]);
  return <main ref={scroller} tabIndex={-1} className="work-area flex-1 overflow-y-auto">
    <AnimatePresence mode="wait" initial={false} custom={direction} onExitComplete={() => { if (scroller.current) scroller.current.scrollTop = 0; }}>
      <motion.div key={key} className="page" custom={direction} variants={page} initial="enter" animate="shown" exit="leave">
        {children}
      </motion.div>
    </AnimatePresence>
  </main>;
}
