import { chromium, type Browser, type BrowserContext, type Frame, type Page } from "playwright-core";
import { fetchApprovedAoc4, type ApprovedAoc4 } from "../src/aoc4Approval.js";
import { aoc4Target, fillAoc4Draft } from "../src/content/aoc4.js";

export function createApprovedBrowser(api: string, token: string) {
  let session: { browser: Browser; context: BrowserContext; approval: ApprovedAoc4 } | null = null;
  let busy = false;

  function address(raw: string) {
    const url = new URL(raw);
    return ["mca.gov.in", "www.mca.gov.in"].includes(url.hostname) ? url.origin + url.pathname : "Other page";
  }

  function sameApproval(a: ApprovedAoc4, b: ApprovedAoc4) {
    return a.filingId === b.filingId && a.revision === b.revision && a.datasetHash === b.datasetHash;
  }

  async function inspect(context: BrowserContext, approved: ApprovedAoc4) {
    const ready: { page: Page; frame: Frame; url: string }[] = [];
    const tabs = [];
    for (const page of context.pages()) {
      const tab = { address: address(page.url()), formsFound: 0, verified: false, issue: "" };
      for (const frame of page.frames()) {
        const url = frame.url();
        if (!aoc4Target(url, false)) continue;
        tab.formsFound += 1;
        try {
          await frame.evaluate(fillAoc4Draft, { approved, url, mode: "check" });
          ready.push({ page, frame, url });
          tab.verified = true;
        } catch {
          tab.issue = "Draft matched the AOC-4 address, but its CIN and financial period could not be verified.";
        }
      }
      tabs.push(tab);
    }
    return { ready, tabs };
  }

  return async (action: "open" | "inspect" | "fill" | "close", companyId: string, year: string) => {
    if (busy) throw new Error("An autofill operation is already in progress.");
    busy = true;
    try {
      if (!session?.browser.isConnected()) session = null;
      if (action === "close") {
        await session?.browser.close();
        session = null;
        return { tabs: [] };
      }

      const approved = await fetchApprovedAoc4(api, token, companyId, year);
      if (approved.sample) throw new Error("Use a real CA-approved filing to open an MCA draft.");
      if (session && !sameApproval(session.approval, approved)) {
        throw new Error("The selected filing or its approval changed. Close the autofill browser and start again.");
      }
      if (action === "open") {
        if (!session) {
          const browser = await chromium.launch({ channel: "chrome", headless: false });
          try {
            const context = await browser.newContext();
            const page = await context.newPage();
            await page.goto("https://www.mca.gov.in/", { waitUntil: "domcontentloaded", timeout: 15000 });
            session = { browser, context, approval: approved };
          } catch (error) {
            await browser.close();
            throw error;
          }
        }
        return { tabs: session.context.pages().map((page) => ({ address: address(page.url()) })) };
      }

      if (!session) throw new Error("Open the dedicated Chrome window from the dashboard first.");
      const { ready, tabs } = await inspect(session.context, approved);
      if (action === "inspect") return { tabs, ready: ready.length === 1 };
      if (ready.length !== 1) {
        const locations = tabs.map((tab) => [tab.address, tab.issue].filter(Boolean).join(" · ")).join("; ");
        throw new Error(`Found ${ready.length} matching AOC-4 drafts. Dedicated Chrome tabs: ${locations || "none"}. Open one draft with the approved CIN and period.`);
      }
      const [{ page, frame, url }] = ready;
      const topUrl = page.url();
      const results = await frame.evaluate(fillAoc4Draft, { approved, url, mode: "fill" });
      if (page.url() !== topUrl || frame.url() !== url) throw new Error("MCA navigated during autofill. Review the draft before retrying.");
      return { results, address: address(page.url()) };
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message.includes("Execution context was destroyed") || message.includes("Target page, context or browser has been closed")) {
        throw new Error("MCA navigated away or the browser closed. Review the draft before retrying.");
      }
      if (/browserType\.launch|page\.goto/.test(message)) throw new Error("Could not open MCA in Chrome. Check that Chrome is installed and MCA is reachable.");
      throw error;
    } finally {
      busy = false;
    }
  };
}
