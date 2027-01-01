export const CONTENT_VERSION = "0.2.0";
const RELOAD_HELP = "Chrome has not loaded the updated extension permissions. Open chrome://extensions, reload WhiteMatrix MCA Autopilot, then refresh the MCA form.";

export async function connectContentScript(api: typeof chrome, tabId: number, expectedPath: string) {
  const probe = async () => {
    try { return await api.tabs.sendMessage(tabId, { type: "MCA_PING" }, { frameId: 0 }); }
    catch { return null; }
  };
  const valid = (ping: any) => ping?.ok === true && ping.version === CONTENT_VERSION && ping.path === expectedPath;
  let ping = await probe();
  if (!valid(ping)) {
    if (typeof api.scripting?.executeScript !== "function") throw new Error(RELOAD_HELP);
    try {
      await api.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: ["content.js"] });
    } catch {
      throw new Error("Chrome could not connect to this form. Check the extension's site access for MCA, reload the extension, then refresh the form.");
    }
    ping = await probe();
  }
  // Chrome keeps running the old script in open pages until the extension itself is reloaded.
  if (ping?.ok && ping.version !== CONTENT_VERSION) throw new Error("An older version is still running on this page. Open chrome://extensions, press reload on this extension, then refresh the MCA form.");
  if (!valid(ping)) throw new Error("The form did not respond to the updated extension. Refresh the form and try again.");
  if (!Number.isInteger(ping.controls) || ping.controls < 1) throw new Error("The extension is connected, but the form controls are not ready. Wait for the form to load and try again.");
  return ping;
}
