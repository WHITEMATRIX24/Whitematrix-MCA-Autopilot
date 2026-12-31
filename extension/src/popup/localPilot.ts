const pilotPattern = "http://127.0.0.1:4188/*";

export async function findPilotTab() {
  const tabs = (await chrome.tabs.query({ url: pilotPattern })).filter((tab) =>
    tab.id !== undefined && /^http:\/\/127\.0\.0\.1:4188\/employee\/(?!login(?:[/?#]|$))/.test(tab.url ?? ""),
  );
  return tabs.find((tab) => tab.active)?.id ?? (tabs.length === 1 ? tabs[0].id : undefined);
}

export async function pilotRequest(api: typeof chrome, tabId: number, target?: { companyId: string; year: string }) {
  const [frame] = await api.scripting.executeScript({
    target: { tabId },
    args: [target ?? null],
    func: async (filing: { companyId: string; year: string } | null) => {
      if (location.origin !== "http://127.0.0.1:4188" || !location.pathname.startsWith("/employee/") ||
          location.pathname === "/employee/login") return null;
      const session = JSON.parse(sessionStorage.getItem("mca-session") ?? "null");
      if (session?.workspace !== "employee") return null;
      const selected = JSON.parse(sessionStorage.getItem("mca-employee-filing") ?? "null") as {
        company?: string; year?: string;
      } | null;
      const path = filing
        ? "/api/v1/companies/" + encodeURIComponent(filing.companyId) + "/approved-filing-snapshot?" +
          new URLSearchParams({ financialYear: filing.year })
        : "/api/v1/companies";
      const options: RequestInit = {
        headers: { Authorization: "Bearer local-pilot-employee" },
        credentials: "same-origin", cache: "no-store", redirect: "error",
        signal: AbortSignal.timeout(12000),
      };
      let response = await fetch(path, options);
      if (response.status === 401) {
        // The loopback server issues a new browser cookie after a restart.
        // Refresh it without reloading the Employee tab or touching the MCA tab.
        const refreshed = await fetch("/", {
          credentials: "same-origin", cache: "no-store", redirect: "error", signal: options.signal,
        });
        if (refreshed.ok) response = await fetch(path, options);
      }
      return { status: response.status, data: await response.json().catch(() => null), selected };
    },
  });
  if (!frame?.result) throw new Error("Keep one signed-in Employee tab open in the local pilot. If it is still opening, retry once it finishes loading.");
  return frame.result;
}
