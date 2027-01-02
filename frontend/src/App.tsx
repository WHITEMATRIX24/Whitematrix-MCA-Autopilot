import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { fetchOfficeToken, needsFirstAccount, requestAccount, SAMPLE_TOKEN, SESSION_ENDED } from "./api/client.js";
import { CaWorkspace } from "./pages/CaWorkspace.js";
import { EmployeeWorkspace } from "./pages/EmployeeWorkspace.js";
import { LoginPage, type CreateAccountPayload, type LoginPayload } from "./pages/LoginPage.js";
import { EMPLOYEE_SCREENS, LANDING, resolveRoute, WORKSPACE_ROLES, type Session } from "./routes.js";

const SESSION = "mca-session";
const pilot = import.meta.env.VITE_PILOT === "true";
/** The fixed token of a session with no account: the local pilot, or sample data under `npm run dev:sample`. */
const openToken = () => pilot ? "local-pilot" : import.meta.env.MODE === "sample" ? SAMPLE_TOKEN : null;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function savedSession(): Session | null {
  try {
    const { workspace, name, role, ...saved } = JSON.parse(sessionStorage.getItem(SESSION) ?? "{}");
    const accessToken = openToken() ?? saved.accessToken;
    return (workspace === "employee" || workspace === "ca") && typeof name === "string" && typeof accessToken === "string"
      ? { workspace, name, role, accessToken } : null;
  } catch { return null; }
}

async function officeSession(workspace: Session["workspace"], email: string, password: string) {
  const { accessToken, role } = await fetchOfficeToken(email, password);
  if (!WORKSPACE_ROLES[workspace].includes(role))
    throw new Error(workspace === "ca" ? "This account can't open the CA side. Choose Employee." : "This account can't open the workspace. Ask your administrator.");
  return { accessToken, role };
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
  const [ended, setEnded] = useState(false);
  const [firstAccount, setFirstAccount] = useState(false);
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

  async function signIn({ role: workspace, username: name, password }: LoginPayload) {
    const next: Session = { workspace, name, accessToken: openToken() ?? "" };
    if (next.accessToken) await pause(350);
    else Object.assign(next, await officeSession(workspace, name, password));
    // Let the button show its tick before the workspace opens.
    signingIn.current = window.setTimeout(() => {
      try { sessionStorage.setItem(SESSION, JSON.stringify(next)); }
      catch { /* Signed in until reload when storage is off. */ }
      setEnded(false);
      setSession(next);
      go(LANDING[workspace], true);
    }, 450);
  }
  async function createAccount({ role, fullName, username, password }: CreateAccountPayload) {
    const { active, message } = await requestAccount({ fullName, email: username, password, role: role === "ca" ? "ca_partner" : "ca_associate" });
    if (!active) return message;
    await signIn({ role: "employee", username, password });
  }
  useEffect(() => {
    if (session || openToken()) return setFirstAccount(false);
    let here = true;
    void needsFirstAccount().then((first) => { if (here) setFirstAccount(first); });
    return () => { here = false; };
  }, [session]);
  function signOut() {
    try { sessionStorage.removeItem(SESSION); } catch { /* Nothing was stored. */ }
    const role = session!.workspace;
    setSession(null);
    go(`/${role}/login`);
  }
  useEffect(() => {
    if (!session?.accessToken || openToken()) return;
    const end = () => { setEnded(true); signOut(); };
    window.addEventListener(SESSION_ENDED, end);
    return () => window.removeEventListener(SESSION_ENDED, end);
  }, [session]);
  function toggleLight() {
    setLight(!light);
    try { localStorage.setItem("mca-theme", light ? "dark" : "light"); }
    catch { /* Session-only theme when browser storage is disabled. */ }
  }

  const office = !openToken();
  const shared = { path, go, light, toggleLight, onSignOut: signOut };
  return <MotionConfig reducedMotion="user">
    <AnimatePresence initial={false}>
      <motion.div key={session?.workspace ?? "login"} className="app-layer" variants={layer} initial="enter" animate="shown" exit="leave">
        {!session ? <LoginPage
            defaultRole={path.startsWith("/ca/") ? "ca" : "employee"}
            onRoleChange={(role) => go(`/${role}/login`, true)}
            onLogin={signIn}
            usernameLabel={office ? "Work email" : "Username"}
            firstAccount={firstAccount}
            onCreateAccount={office ? createAccount : () => { throw new Error("Accounts are off here. Use any username to look around."); }}
            onForgotPassword={office ? () => { throw new Error("Ask your administrator to reset your password."); } : undefined}
            notice={office ? ended ? "Your session ended. Sign in again." : firstAccount ? "There is no administrator yet. The first account becomes the administrator, who adds or approves everyone else." : undefined : pilot ? "Local pilot. Any username and password will open it. Password recovery is a preview: no emails are sent and any 6-digit code works." : "Preview with sample data. Any username and password will open it, so don't use a real password. Password recovery is a preview too: no emails are sent and any 6-digit code works."}/>
          : session.workspace === "ca" ? <CaWorkspace session={session} {...shared}/>
          : <EmployeeWorkspace session={session} {...shared}/>}
      </motion.div>
    </AnimatePresence>
  </MotionConfig>;
}
