import type { AppScreen } from "./types/workspace.js";

export type Workspace = "employee" | "ca";
export interface Session {
  workspace: Workspace;
  name: string;
  accessToken: string;
  /** The server account's role. Sample and pilot sessions have none. */
  role?: string;
}

/** CAs also open the employee side, where company access and profile checks live. The server enforces every action. */
export const WORKSPACE_ROLES: Record<Workspace, readonly string[]> = {
  employee: ["ca_associate", "ca_partner", "admin"],
  ca: ["ca_partner", "admin"],
};

export const LANDING: Record<Workspace, string> = {
  employee: "/employee/dashboard",
  ca: "/ca/approvals",
};

/** Listed in menu order: page transitions use the order to pick a direction. */
export const EMPLOYEE_SCREENS: ReadonlyArray<readonly [slug: string, screen: AppScreen, title: string]> = [
  ["dashboard", "dashboard", "Overview"],
  ["companies", "select", "Select company"],
  ["company-profile", "master", "Company profile"],
  ["company-facts", "facts", "Saved company details"],
  ["documents", "documents", "Upload documents"],
  ["extraction", "extraction", "Check details"],
  ["review", "employee_review", "Review filing"],
  ["coverage", "coverage", "564-field coverage"],
  ["submit", "submit", "Submit for CA approval"],
  ["accounts", "accounts", "Accounts"],
];

export const employeePath = (screen: AppScreen) =>
  `/employee/${EMPLOYEE_SCREENS.find(([, id]) => id === screen)![0]}`;

/** The page this visitor may see for a requested path. The server must still check every request. */
export function resolveRoute(requested: string, session: Session | null): string {
  const path = requested.replace(/\/+$/, "");
  const [, area, page, id, extra] = path.split("/");
  if (!session) return area === "ca" ? "/ca/login" : "/employee/login";
  if (session.workspace === "employee" && ["/employee/validation", "/employee/submit"].includes(path)) return "/employee/review";
  const known =
    area === session.workspace &&
    extra === undefined &&
    (area === "employee"
      ? id === undefined && EMPLOYEE_SCREENS.some(([slug]) => slug === page) && (page !== "accounts" || session.role === "admin")
      : page === "approvals" || (page === "history" && id === undefined));
  return known ? path : LANDING[session.workspace];
}
