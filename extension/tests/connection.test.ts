import { describe, expect, it, vi } from "vitest";
import { connectContentScript } from "../src/popup/connection.js";

const path = "/form-dir12.html";
const ready = { ok: true, version: "0.1.6", path, controls: 9 };
function chromeMock(sendMessage: any, executeScript?: any) {
  return { tabs: { sendMessage }, scripting: executeScript ? { executeScript } : undefined } as unknown as typeof chrome;
}
describe("popup to content script connection", () => {
  it("accepts the current registered content script without injection", async () => {
    const send = vi.fn().mockResolvedValue(ready), inject = vi.fn();
    await expect(connectContentScript(chromeMock(send, inject), 1, path)).resolves.toEqual(ready);
    expect(inject).not.toHaveBeenCalled();
  });
  it("explains a stale registration without an undefined executeScript crash", async () => {
    const send = vi.fn().mockRejectedValue(new Error("No receiver"));
    await expect(connectContentScript(chromeMock(send), 1, path)).rejects.toThrow("reload WhiteMatrix MCA Autopilot");
  });
  it("injects and verifies the version and form again", async () => {
    const send = vi.fn().mockResolvedValueOnce({...ready, version:"0.1.3"}).mockResolvedValueOnce(ready);
    const inject = vi.fn().mockResolvedValue([]);
    await expect(connectContentScript(chromeMock(send, inject), 1, path)).resolves.toEqual(ready);
    expect(inject).toHaveBeenCalledWith({target:{tabId:1,frameIds:[0]},files:["content.js"]});
    expect(send).toHaveBeenCalledTimes(2);
  });
  it("rejects failed site access, missing controls, and incorrect form paths", async () => {
    await expect(connectContentScript(chromeMock(vi.fn().mockResolvedValue(null), vi.fn().mockRejectedValue(Error("blocked"))),1,path)).rejects.toThrow("site access");
    await expect(connectContentScript(chromeMock(vi.fn().mockResolvedValue({...ready,controls:0})),1,path)).rejects.toThrow("not ready");
    await expect(connectContentScript(chromeMock(vi.fn().mockResolvedValue({...ready,path:"/other"}), vi.fn().mockResolvedValue([])),1,path)).rejects.toThrow("did not respond");
  });
});
