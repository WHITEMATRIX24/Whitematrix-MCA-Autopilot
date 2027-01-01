// Runs the content script in real Chrome, on a copy of MCA's form served at the real address. Nothing reaches MCA.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { build, type Rollup } from "vite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AOC4_IDS } from "../src/content/aoc4-ids.js";
import { AOC4_MAP } from "../src/content/aoc4-map.js";
import { portalValue, type Aoc4Report, type Aoc4Snapshot } from "../src/content/aoc4.js";

const URL = "https://www.mca.gov.in/content/mca/global/en/mca/e-filing/annual-filings/form-aoc4.html";
const CIN = "U72900MH2020PTC000001";
const html = readFileSync(resolve(__dirname, "../test-form/aoc4-mock.html"), "utf8");
const inventory: Array<{ id: number; field: string }> = JSON.parse(readFileSync(resolve(__dirname, "../../backend/app/pipeline/aoc_inventory.json"), "utf8"));
const field = (id: number, selectedValue: string, unit = "inr", status = "approved") =>
  ({ id, label: inventory[id - 1].field, selectedValue, status, candidates: [{ value: selectedValue, unit }] });
const period = [field(7, "2025-04-01"), field(8, "2026-03-31")];
const snapshot = (fields: Aoc4Snapshot["fields"]): Aoc4Snapshot =>
  ({ companyName: "Example Private Limited", companyCin: CIN, financialYear: "2025-26", formType: "AOC-4", formVersion: "v3-2025.07", fields: [...period, ...fields] });
const ids = (list: Array<{ id: number }>) => list.map((f) => f.id);

let browser: Browser, page: Page, script: string;
beforeAll(async () => {
  const entry = resolve(__dirname, "../src/content/index.ts");
  const [{ output }] = await build({ configFile: false, logLevel: "error", build: { write: false, lib: { entry, formats: ["iife"], name: "content" } } }) as Rollup.RollupOutput[];
  script = output[0].code;
  browser = await chromium.launch({ channel: "chrome" });
}, 30000);
afterAll(() => browser?.close());
beforeEach(async () => {
  page = await browser.newPage();
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto(URL);
  await page.evaluate(() => document.querySelectorAll<HTMLInputElement>("input,select,textarea").forEach((el) => { el.dataset.name = el.name; }));
  await page.evaluate("globalThis.chrome = { runtime: { id: 'x', onMessage: { addListener: (f) => { globalThis.listener = f } } } }");
  await page.evaluate(script);
  await box("CINofCompany").fill(CIN);
  return () => page.close();
});
const box = (name: string) => page.locator(`[data-name="${name}"]`);
/** What MCA's scripts do after the page loads, as seen on the signed-in portal. */
const renameLikeMca = () => page.evaluate((ids) => {
  const count: Record<string, number> = {};
  for (const el of document.querySelectorAll<HTMLInputElement>("[data-name]")) {
    const short = ids[el.dataset.name!];
    if (!short) continue;
    const path = "guideContainer-rootPanel-panel-panel-" + short.replace(/(^|-)p(?=-)/g, "$1panel-panel-panel");
    const id = path + (el.type === "radio" ? `__-${count[short] = (count[short] ?? 0) + 1}_widget` : "___widget");
    for (const label of el.labels ?? []) if (label.htmlFor) label.htmlFor = id;
    el.id = id;
    el.name = path + "___jqName";
  }
}, Object.fromEntries(Object.entries(AOC4_IDS).map(([id, name]) => [name, id])));
const openPart = (n: number) => page.click(`[data-part="${n}"]`);
const send = (fields: Aoc4Snapshot["fields"], change: object = {}) =>
  page.evaluate((message) => new Promise((done) => (globalThis as any).listener(message, { id: "x" }, done)),
    { type: "FILL_AOC4", url: URL, snapshot: { ...snapshot(fields), ...change } }) as Promise<{ ok: boolean; error?: string; report: Aoc4Report }>;

it("finds every mapped field exactly once on MCA's form", async () => {
  const names = [...new Set(Object.values(AOC4_MAP).map((n) => n.split("#")[0]))];
  const wrong = await page.evaluate((all) => all.filter((n) => {
    const found = [...document.querySelectorAll<HTMLInputElement>(`[data-name="${n}"]`)];
    return !found.length || (found.length > 1 && found.some((el) => el.type !== "radio"));
  }), names);
  expect(wrong).toEqual([]);
  expect(Object.keys(AOC4_MAP)).toHaveLength(390);
});

describe.each([["as in MCA's HTML", false], ["after MCA's scripts rename them", true]])("with control names %s", (_, renamed) => {
beforeEach(async () => { if (renamed) await renameLikeMca(); });

it("fills every amount on every part, each in its own box", async () => {
  // A different number for each box, so a value in the wrong box cannot pass.
  const types = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll<HTMLInputElement>("input")].map((el) => [el.dataset.name, [el.type, el.maxLength]])));
  const amounts = Object.entries(AOC4_MAP).filter(([, name]) => types[name]?.[0] === "text" && types[name][1] === 18).map(([id]) => Number(id));
  expect(amounts.length).toBeGreaterThan(280);
  const filled: number[] = [];
  for (const part of [1, 2, 3, 4, 5, 6, 7]) {
    await openPart(part);
    const { report } = await send(amounts.map((id) => field(id, String(100000 + id))));
    expect(report.attention).toEqual([]);
    filled.push(...ids(report.filled));
  }
  expect(filled.filter((id) => id > 8).sort((a, b) => a - b)).toEqual(amounts);
  for (const id of amounts) expect(await box(AOC4_MAP[id]).inputValue()).toBe(String(100000 + id));
}, 60000);

it("handles dates, lists, choices and repeated rows, and never saves or submits", async () => {
  await page.evaluate(() => { const row = document.querySelector("[data-name=DINorIncome]")!.closest(".guideTableRowNode")!; row.after(row.cloneNode(true)); });
  const { report } = await send([field(9, "25/08/2026"), field(13, "00000001"), field(15, "Director"), field(17, "00000002"), field(31, "Yes"), field(404, "7")]);
  expect(report.attention).toEqual([]);
  expect(ids(report.filled)).toEqual([7, 8, 9, 13, 15, 17, 31]);
  expect(ids(report.byHand)).toEqual([404]);
  expect(await box("toDate").inputValue()).toBe("2026-03-31");
  expect(await box("textbox1643785189026").inputValue()).toBe("2026-08-25");
  expect(await box("DINorIncome").nth(0).inputValue()).toBe("00000001");
  expect(await box("DINorIncome").nth(1).inputValue()).toBe("00000002");
  expect(await box("whetherAnnualGeneralMeeting").nth(0).isChecked()).toBe(true);
  expect(await page.evaluate("window.pressed")).toBeUndefined();
});

it("returns to boxes the portal unlocks one answer at a time", async () => {
  await page.evaluate(() => {
    const el = (name: string) => document.querySelector<HTMLInputElement>(`[data-name="${name}"]`)!;
    const chain = ["whetherAnnualGeneralMeeting", "ifyesDateOfAGM", "dueDateOfAGM"];
    chain.slice(1).forEach((name, i) => {
      el(name).disabled = true;
      el(chain[i]).addEventListener("change", () => setTimeout(() => { el(name).disabled = false; }, 200));
    });
    el("numberAuditors").disabled = true;
  });
  const { report } = await send([field(33, "2026-09-30"), field(32, "2026-09-25"), field(31, "Yes"), field(44, "1")]);
  expect(ids(report.filled).sort((a, b) => a - b)).toEqual([7, 8, 31, 32, 33]);
  expect(report.attention.concat(report.notOnPage).map((f) => f.id)).toEqual([44]);
});

it("leaves anything doubtful alone and says why", async () => {
  await openPart(3);
  await box("FiguresAtEndOfCurrentReporting1").fill("999");
  await box("FiguresAtEndOfCurrentReporting14").evaluate((el: HTMLInputElement) => { el.readOnly = true; el.value = "5"; });
  await box("FiguresAtEndOfCurrentReporting6").evaluate((el: HTMLInputElement) => el.addEventListener("change", () => { el.value = ""; }));
  const { report } = await send([field(78, "1000"), field(79, "12.5", "lakhs"), field(80, "5", "inr", "conflicting_information"), field(82, "70"), field(91, "6"), field(92, "(2,500)")]);
  expect(Object.fromEntries(report.attention.map((f) => [f.id, f.reason]))).toEqual({
    78: "the portal already shows something else", 79: "approved in lakhs, the portal needs full rupees", 80: "sources disagree",
    82: "the portal changed or cleared it", 91: "locked by the portal and different from the approved value",
  });
  expect(ids(report.filled)).toEqual([92]);
  expect(await box("FiguresAtEndOfCurrentReporting1").inputValue()).toBe("999");
  expect(await box("FiguresAtEndOfCurrentReporting16").inputValue()).toBe("-2500");
});

it("stops before typing for the wrong company, year, form version or page, even on a later part", async () => {
  await openPart(3);
  const capital = [field(78, "1000")];
  expect((await send(capital, { companyCin: "U72900MH2020PTC000002" })).error).toMatch(/different company/);
  expect((await send(capital, { formVersion: "v4" })).error).toMatch(/form version/);
  await box("toDate").evaluate((el: HTMLInputElement) => { el.value = "2025-03-31"; });
  expect((await send(capital)).error).toMatch(/different financial year/);
  await box("CINofCompany").evaluate((el: HTMLInputElement) => { el.value = ""; });
  expect((await send(capital)).error).toMatch(/Choose the company/);
  expect(await box("FiguresAtEndOfCurrentReporting1").inputValue()).toBe("");
});

it("checks the year from the approved filing when its dates were not extracted", async () => {
  const fields = [field(7, "2025-04-01"), { ...field(8, ""), selectedValue: null }, field(3, "7")];
  const { report } = await send([], { fields });
  expect(ids(report.filled)).toEqual([7, 3]);
  expect(report.attention).toEqual([{ id: 8, label: "Financial year to", reason: "not in the approved filing" }]);
  await box("toDate").evaluate((el: HTMLInputElement) => { el.value = "2025-03-31"; });
  expect((await send([], { fields })).error).toMatch(/different financial year/);
});
});

it("knows the boxes by the ids seen on the signed-in portal", () => {
  expect(AOC4_IDS["panel1AOC4-p-guidedropdownlist_co"]).toBe("CIN_Number_Professional_User");
  expect(AOC4_IDS["panel1AOC4-panel_478261092_copy-panel_252196987-guidetextbox_copy"]).toBe("fromDate");
  expect(AOC4_IDS["panel1AOC4-panel_478261092_copy-panel_252196987-guidetextbox_copy_673278796"]).toBe("toDate");
  const mapped = new Set(Object.values(AOC4_MAP).map((name) => name.split("#")[0]));
  const byId = new Set(Object.values(AOC4_IDS));
  expect([...mapped].filter((name) => !byId.has(name))).toEqual([]);
});

it("keeps meaning when it changes the format", () => {
  expect(["₹ 1,00,000", "(5,000)", "00000001", "12.50", "U72900MH2020PTC000001"].map(portalValue))
    .toEqual(["100000", "-5000", "00000001", "12.50", "U72900MH2020PTC000001"]);
});
