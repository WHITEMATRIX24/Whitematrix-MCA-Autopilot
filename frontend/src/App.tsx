import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { SAMPLE_TOKEN } from "./api/client.js";
import { CaWorkspace } from "./pages/CaWorkspace.js";
import { EmployeeWorkspace } from "./pages/EmployeeWorkspace.js";
import { LoginPage, type LoginPayload } from "./pages/LoginPage.js";
import { EMPLOYEE_SCREENS, LANDING, resolveRoute, type Session } from "./routes.js";

const SESSION = "mca-session";
const pilot = import.meta.env.VITE_PILOT === "true";
const accessToken = (workspace: Session["workspace"]) => pilot ? `local-pilot-${workspace}` : SAMPLE_TOKEN;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function savedSession(): Session | null {
  try {
    const { workspace, name } = JSON.parse(sessionStorage.getItem(SESSION) ?? "{}");
    return (workspace === "employee" || workspace === "ca") && typeof name === "string" ? { workspace, name, accessToken: accessToken(workspace) } : null;
  } catch { return null; }
}

function pageTitle(path: string) {
  const [, area, page, id] = path.split("/");
  const title = area === "employee" ? EMPLOYEE_SCREENS.find(([slug]) => slug === page)?.[2]
    : id ? "Filing review" : page === "history" ? "Approval history" : "Approval dashboard";
  return `${title} | MCA Autopilot`;
}

// The arriving screen is already opaque underneath, so the page never flashes between the two.
const layer = {
  enter: { scale: 0.985, zIndex: 0 },
  shown: { opacity: 1, scale: 1, zIndex: 0, transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] as const } },
  leave: { opacity: 0, scale: 1.015, zIndex: 1, pointerEvents: "none" as const, transition: { duration: 0.38, ease: "easeInOut" as const, zIndex: { duration: 0 } } },
};

export function App() {
  const [session, setSession] = useState<Session | null>(savedSession);
  const [requested, setRequested] = useState(window.location.pathname);
  const signingIn = useRef(0);
  const [light, setLight] = useState(() => {
    try { return localStorage.getItem("mca-theme") !== "dark"; }
    catch { return true; }
  });
  const path = resolveRoute(requested, session);

  function go(to: string, replace = false) {
    if (to !== window.location.pathname) window.history[replace ? "replaceState" : "pushState"](null, "", to);
    setRequested(to);
  }
  useEffect(() => {
    const sync = () => setRequested(window.location.pathname);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.clearTimeout(signingIn.current);
    };
  }, []);
  useEffect(() => { if (path !== window.location.pathname) go(path, true); }, [path, requested]);
  useEffect(() => { if (session) document.title = pageTitle(path); }, [path, session]);

  // shortcut: a local session with no credential check. Replace with the role-specific server login when the backend is connected.
  async function signIn({ role, username }: LoginPayload) {
    await pause(350);
    // Let the button show its tick before the workspace opens.
    signingIn.current = window.setTimeout(() => {
      try { sessionStorage.setItem(SESSION, JSON.stringify({ workspace: role, name: username })); }
      catch { /* Signed in until reload when storage is off. */ }
      setSession({ workspace: role, name: username, accessToken: accessToken(role) });
      go(LANDING[role], true);
    }, 450);
  }
  function signOut() {
    try { sessionStorage.removeItem(SESSION); } catch { /* Nothing was stored. */ }
    const role = session!.workspace;
    setSession(null);
    go(`/${role}/login`);
  }
  function toggleLight() {
    setLight(!light);
    try { localStorage.setItem("mca-theme", light ? "dark" : "light"); }
    catch { /* Session-only theme when browser storage is disabled. */ }
  }

  const shared = { path, go, light, toggleLight, onSignOut: signOut };
  return <MotionConfig reducedMotion="user">
    <AnimatePresence initial={false}>
      <motion.div key={session?.workspace ?? "login"} className="app-layer" variants={layer} initial="enter" animate="shown" exit="leave">
        {!session ? <LoginPage
            defaultRole={path.startsWith("/ca/") ? "ca" : "employee"}
            onRoleChange={(role) => go(`/${role}/login`, true)}
            onLogin={signIn}
            onCreateAccount={() => { throw new Error("Account requests open once the server is connected. Use any username to look around."); }}
            notice={pilot ? "Local pilot. Any username and password will open it. Password recovery is a preview: no emails are sent and any 6-digit code works." : "Preview with sample data. Any username and password will open it, so don't use a real password. Password recovery is a preview too: no emails are sent and any 6-digit code works."}/>
          : session.workspace === "ca" ? <CaWorkspace session={session} {...shared}/>
          : <EmployeeWorkspace session={session} {...shared}/>}
      </motion.div>
    </AnimatePresence>
  </MotionConfig>;
}
