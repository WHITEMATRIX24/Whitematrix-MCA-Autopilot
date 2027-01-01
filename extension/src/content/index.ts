import { AOC4_FORM_VERSION, fillAoc4, trialFields, unknownBoxes } from "./aoc4.js";

if (!(globalThis as any).__mcaAutopilot020) {
(globalThis as any).__mcaAutopilot020 = true;
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id === chrome.runtime.id && message?.type === "MCA_PING") { sendResponse({ok:true,version:"0.2.0",path:location.pathname,controls:document.querySelectorAll("input,select,textarea").length}); return false; }
  if (sender.id === chrome.runtime.id && message?.type === "FILL_AOC4") {
    const { protocol, hostname, pathname, href } = location;
    const live = protocol === "https:" && (hostname === "mca.gov.in" || hostname.endsWith(".mca.gov.in")) && pathname.endsWith("/form-aoc4.html");
    const test = ["localhost", "127.0.0.1"].includes(hostname) && pathname.endsWith("/aoc4-mock.html");
    const { snapshot, url } = message;
    if (!(live || test) || url !== href || snapshot?.formType !== "AOC-4" || snapshot.formVersion !== AOC4_FORM_VERSION) {
      sendResponse({ ok: false, error: "Open MCA's online AOC-4 form, then use an approved filing prepared for the same form version." });
      return false;
    }
    // Fixed when the extension is built: the normal build has no way to fill without an approved filing.
    const trial = import.meta.env.MODE === "portal-test";
    fillAoc4(document, trial ? { ...snapshot, fields: trialFields(document) } : snapshot, undefined, trial).then(
      (report) => {
        if (trial) report.attention.push(...unknownBoxes(document));
        sendResponse({ ok: true, report });
      },
      (error) => sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }),
    );
    return true;
  }
  return false;
});
}
