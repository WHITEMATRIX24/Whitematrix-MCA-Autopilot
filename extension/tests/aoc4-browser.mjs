import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { fetchApprovedAoc4 } from "../src/aoc4Approval.ts";
import { aoc4Target, fillAoc4Draft } from "../src/content/aoc4.ts";
import { saveMcaDraft } from "../src/content/mcaDraftSave.ts";

const cin = "U72900MH2020PTC000001";
const year = "2025-26";
const fields = [
  [1, cin], [7, "2025-04-01"], [8, "31/03/2026"], [6, "audit@example.test"],
  [9, "03/06/2026"], [10, "Adopted"], [31, "Yes"], [32, "2026-09-25"],
  [34, "No"], [78, "50000"], [106, "123456.78"], [407, "00000001"],
].map(([id, selectedValue]) => ({ id, selectedValue, status: "approved" }));

test("uses a current approval and fills an AOC-4 fixture without navigating or submitting", async () => {
  const fixture = await readFile(new URL("../test-form/aoc4-mock.html", import.meta.url));
  let current = true;
  const api = {
    filingId: "test-filing", revision: 3, status: "ready_for_filing",
    snapshot: { companyId: "test-company", companyName: "Sample company", companyCin: cin, financialYear: year,
      formType: "AOC-4", formVersion: "v3-2025.07", datasetHash: "a".repeat(64), fields },
  };
  const server = createServer((req, res) => {
    if (req.url === "/aoc4-mock.html") {
      res.setHeader("Content-Type", "text/html");
      res.end(fixture);
      return;
    }
    if (req.headers.authorization !== "Bearer test-token") { res.writeHead(401).end(); return; }
    if (!current) { res.writeHead(409).end(); return; }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(api));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = "http://127.0.0.1:" + server.address().port;
    const url = origin + "/aoc4-mock.html";
    assert.equal(aoc4Target(url, true), true);
    assert.equal(aoc4Target(url, false), false);
    assert.equal(aoc4Target("https://mca.gov.in.example/aoc4-mock.html", true), false);
    assert.equal(aoc4Target("https://mca.gov.in.example/form-aoc4.html", false), false);
    assert.equal(aoc4Target("https://www.mca.gov.in/content/mca/global/en/home.html", false), false);
    assert.equal(aoc4Target("https://mca.gov.in/content/mca/global/en/mca/e-filing/annual-filings/form-aoc4.html/?draft=1", false), true);
    const getApproved = () => fetchApprovedAoc4(origin + "/api/v1", "test-token", "test-company", year);
    const approved = await getApproved();
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    try {
      const page = await browser.newPage();
      await page.goto(url);
      await assert.rejects(page.evaluate(fillAoc4Draft, {
        approved: { ...approved, cin: "U72900MH2020PTC000002" }, url, mode: "fill",
      }), /CIN must be visible and match/);
      assert.equal(await page.locator("#email").inputValue(), "");
      await page.evaluate(fillAoc4Draft, { approved, url, mode: "check" });
      assert.equal(await page.locator("#email").inputValue(), "");
      const results = await page.evaluate(fillAoc4Draft, { approved, url, mode: "fill" });
      assert.deepEqual(results.filter((item) => item.status === "filled").map(({ id }) => id), [6, 9, 10, 31, 32, 34, 78, 106]);
      assert.equal(await page.locator('[id$="-capital-current"]').inputValue(), "50000");
      assert.equal(await page.locator('[id$="-capital-prior"]').inputValue(), "");
      assert.equal(results.find(({ id }) => id === 407).status, "skipped");
      assert.equal(await page.locator("#email").inputValue(), "audit@example.test");

      await page.goto(url);
      await page.locator("#cin,#company-name").evaluateAll((nodes) => nodes.forEach((node) => { node.value = ""; }));
      const lookupResult = await page.evaluate(fillAoc4Draft, { approved, url, mode: "extension" });
      assert.ok(lookupResult.some(({id,status}) => id === 1 && status === "filled"));
      assert.ok(lookupResult.some(({id,status}) => id === 4 && status === "matching"));
      assert.equal(await page.locator("#cin").inputValue(), cin);
      assert.equal(await page.locator("#company-name").inputValue(), "Sample company");
      assert.equal(await page.locator("#company-search").inputValue(), "");
      assert.equal(await page.locator("body").getAttribute("data-name-search"), null);
      assert.equal(await page.locator("#email").inputValue(), "audit@example.test");

      await page.goto(url);
      await page.locator("#cin,#company-name").evaluateAll((nodes) => nodes.forEach((node) => { node.value = ""; }));
      await page.locator("body").evaluate((node) => { node.dataset.companyLookupOnly = "true"; });
      const byName = await page.evaluate(fillAoc4Draft, { approved, url, mode: "extension" });
      assert.equal(byName.some(({ id }) => id === 0), false);
      assert.equal(await page.locator("#company-search").inputValue(), "Sample company");
      assert.equal(await page.locator("body").getAttribute("data-wrong-company-selected"), null);
      assert.equal(await page.locator("#cin").inputValue(), cin);
      assert.equal(await page.locator("#email").inputValue(), "audit@example.test");
      assert.equal(await page.locator("#board").inputValue(), "2026-06-03");
      assert.equal(await page.locator("#nature").inputValue(), "adopted");
      assert.equal(await page.locator("[name=agm]:checked").inputValue(), "Y");
      assert.equal(await page.locator("[name=extension]:checked").inputValue(), "N");
      assert.equal(await page.locator("#agm-date").inputValue(), "2026-09-25");
      assert.equal(await page.locator("#assets").inputValue(), "123456.78");
      assert.equal(await page.locator("#prior-assets").inputValue(), "");
      assert.equal(await page.locator("body").getAttribute("data-submitted"), null);
      assert.equal(await page.locator("#otp").inputValue(), "");

      await page.evaluate(() => {
        const form = document.querySelector("form");
        form.id = "guideContainerForm";
        const prefix = "guideContainer-rootPanel-panel-panel-";
        const buttons = ["panel1AOC4-panel_copy_790625936-nextitemnav___widget", "panel2AOC4-panel_copy_1258675259-nextitemnav___widget"]
          .map((suffix) => {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = "Save";
            button.id = prefix + suffix;
            form.append(button);
            return button;
          });
        const upload = document.createElement("input");
        upload.type = "file";
        upload.hidden = true;
        form.append(upload);
        buttons[1].disabled = true;
        buttons[0].onclick = () => { buttons[0].disabled = true; buttons[1].disabled = false; };
        buttons[1].onclick = () => { buttons[1].disabled = true; upload.hidden = false; };
      });
      const saveInputs = { url, cin, period: ["2025-04-01", "31/03/2026"] };
      const wrongCompany = await page.evaluate(saveMcaDraft, { ...saveInputs, cin:"U72900MH2020PTC000002", saved:[] });
      assert.equal(wrongCompany.state, "stopped");
      const firstSave = await page.evaluate(saveMcaDraft, { ...saveInputs, saved: [] });
      assert.equal(firstSave.state, "saved");
      const attachmentStage = await page.evaluate(saveMcaDraft, { ...saveInputs, saved: [firstSave.checkpoint] });
      assert.equal(attachmentStage.state, "saved");
      assert.match(attachmentStage.message, /upload the documents manually/);
      const noMoreSaves = await page.evaluate(saveMcaDraft, { ...saveInputs, saved: [firstSave.checkpoint, attachmentStage.checkpoint] });
      assert.equal(noMoreSaves.state, "unavailable");
      assert.equal(await page.locator('input[type="file"]').inputValue(), "");
      assert.equal(await page.locator("body").getAttribute("data-submitted"), null);

      await page.evaluate(() => {
        const section = document.createElement("section");
        section.innerHTML = '<h2>Declaration</h2><label>Resolution number <input id="resolution"></label>' +
          '<label>Board resolution date <input id="resolution-date" type="date"></label>' +
          '<label>Designation <select id="declaration-designation"><option value="">Select</option><option>Director</option></select></label>' +
          '<label>DIN <input id="declaration-din"></label><label>Attachment <input id="attachment" type="file"></label>' +
          '<label>I declare <input id="declaration-checkbox" type="checkbox"></label>';
        document.querySelector("form").append(section);
      });
      const declarationValues = [[404,"3"],[405,"2026-09-25"],[406,"Director"],[407,"00000001"]].map(([id,value])=>({id,value}));
      const declarationResults = await page.evaluate(fillAoc4Draft, { approved: { ...approved, fields:[...approved.fields.filter(({id})=>id!==407),...declarationValues] }, url, mode:"extension" });
      assert.deepEqual(declarationResults.filter(({id,status})=>id>=404&&id<=407&&status==="filled").map(({id})=>id),[404,405,406,407]);
      assert.equal(await page.locator("#attachment").inputValue(), "");
      assert.equal(await page.locator("#declaration-checkbox").isChecked(), false);

      await page.goto(url);
      await page.evaluate(() => {
        const prefix = "guideContainer-rootPanel-panel-panel-panel1AOC4-";
        for (const [scope, identifier, heading] of [
          ["panel_2074267803-panel_478261092_copy_1688980105", "DIN or Income-tax PAN", "Date of signing of financial statements"],
          ["panel_2074267803_cop-panel_478261092_copy", "DIN/PAN", "Date of signing of Board's Report"],
        ]) {
          const table = document.createElement("table");
          table.id = prefix + scope + "-table___guide-item-container";
          table.innerHTML = '<tr><th>' + identifier + '</th><th>Name</th><th>Designation</th><th></th><th></th><th>' + heading + '</th></tr>' +
            '<tr><td><input></td><td><input readonly></td><td><select><option value="">Select Here</option><option value="director">Director</option></select></td><td></td><td></td><td><input placeholder="DD/MM/YYYY"></td></tr>'.repeat(2);
          Array.from(table.rows).slice(1).forEach((row) => {
            row.cells[0].querySelector("input").addEventListener("change", (event) => {
              row.cells[1].querySelector("input").value = event.target.value === "00000001" ? "Sample One" : "Sample Two";
            });
          });
          document.body.append(table);
        }
      });
      const signatories = [[13,17],[22,26]].flatMap((ids) => ids.flatMap((id,index) =>
        [index ? "00000002" : "00000001", index ? "Sample Two" : "Sample One", "Director", "2026-09-25"]
          .map((value,offset) => ({ id:id+offset,value }))));
      const signatoryResults = await page.evaluate(fillAoc4Draft, { approved: { ...approved, fields: [...approved.fields, ...signatories] }, url, mode: "extension" });
      assert.deepEqual(signatoryResults.filter(({id,status}) => id>=13 && id<=29 && status==="filled").map(({id})=>id), [13,15,16,17,19,20,22,24,25,26,28,29]);
      assert.deepEqual(signatoryResults.filter(({id,status}) => id>=13 && id<=29 && status==="matching").map(({id})=>id), [14,18,23,27]);

      await page.goto(url);
      await page.locator("#period-from").fill("");
      await page.locator("#period-to").fill("2027-03-31");
      const wrongYear = await page.evaluate(fillAoc4Draft, { approved, url, mode: "extension" });
      assert.equal(wrongYear[0].id, 0);
      assert.equal(await page.locator("#period-from").inputValue(), "");
      assert.equal(await page.locator("#period-to").inputValue(), "2027-03-31");
      assert.equal(await page.locator("#email").inputValue(), "");
      await page.locator("#period-to").fill("");
      const blankYear = await page.evaluate(fillAoc4Draft, { approved, url, mode: "extension" });
      assert.deepEqual(blankYear.slice(0, 2), [{ id: 7, status: "filled" }, { id: 8, status: "filled" }]);
      assert.equal(await page.locator("#period-from").inputValue(), "2025-04-01");
      assert.equal(await page.locator("#period-to").inputValue(), "2026-03-31");
      assert.equal(await page.locator("#email").inputValue(), "audit@example.test");

      await page.goto(url);
      await page.locator("#email").fill("existing@example.test");
      const repeated = await page.evaluate(fillAoc4Draft, { approved, url, mode: "fill" });
      assert.equal(repeated.find(({ id }) => id === 6).status, "needs_review");
      assert.equal(await page.locator("#email").inputValue(), "existing@example.test");

      await page.goto(url);
      await page.locator("#email").evaluate((node) => node.addEventListener("change", () => history.replaceState(null, "", "/home")));
      await assert.rejects(page.evaluate(fillAoc4Draft, { approved, url, mode: "fill" }), /navigated away/);
      assert.equal(await page.locator("#board").inputValue(), "");
    } finally {
      await browser.close();
    }
    current = false;
    await assert.rejects(getApproved(), /current CA approval/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
