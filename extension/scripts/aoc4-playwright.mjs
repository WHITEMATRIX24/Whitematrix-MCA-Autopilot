import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { chromium } from "playwright-core";
import { fetchApprovedAoc4 } from "../src/aoc4Approval.ts";
import { aoc4Target, fillAoc4Draft } from "../src/content/aoc4.ts";

const [companyId, year] = process.argv.slice(2);
const { MCA_AUTOPILOT_API: api, MCA_AUTOPILOT_TOKEN: token } = process.env;
if (!companyId || !/^\d{4}-\d{2}$/.test(year ?? "") || !api || !token || !stdin.isTTY) {
  console.error("Set MCA_AUTOPILOT_API and MCA_AUTOPILOT_TOKEN in the local environment. Run: npm run aoc4:fill -w extension -- COMPANY_ID YYYY-YY");
  process.exit(1);
}

const browser = await chromium.launch({ channel: "chrome", headless: false });
const terminal = createInterface({ input: stdin, output: stdout });
try {
  const context = await browser.newContext();
  await (await context.newPage()).goto("https://www.mca.gov.in/");
  await terminal.question("Sign in to MCA in this window, open the AOC-4 draft and confirm its CIN and financial period. Press Enter when ready. ");
  const drafts = context.pages().filter((page) => aoc4Target(page.url(), false));
  if (drafts.length !== 1) throw new Error("Expected one open MCA AOC-4 draft. If MCA returned to Home, check the signed-in session and open the draft manually.");
  const [page] = drafts;
  const url = page.url();
  const approved = await fetchApprovedAoc4(api, token, companyId, year);
  await page.evaluate(fillAoc4Draft, { approved, url, mode: "check" });
  console.log("Verified draft and CA approval revision", approved.revision);
  const results = await page.evaluate(fillAoc4Draft, { approved, url, mode: "fill" });
  console.table(results);
  await terminal.question("Review the draft in MCA. Press Enter only when ready to close this browser window. ");
} catch (error) {
  const message = error instanceof Error ? error.message : "AOC-4 filling stopped.";
  console.error(message.includes("Execution context was destroyed")
    ? "MCA navigated during filling. Check the signed-in session and review any fields already written."
    : message);
  process.exitCode = 1;
  await terminal.question("Check the browser. Press Enter to close it. ");
} finally {
  terminal.close();
  await browser.close();
}
