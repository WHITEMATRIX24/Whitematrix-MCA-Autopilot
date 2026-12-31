import type { ApprovedAoc4 } from "../aoc4Approval.js";

export const AOC4_PORTAL = "https://www.mca.gov.in/content/mca/global/en/mca/e-filing/annual-filings/form-aoc4.html";

export function aoc4Target(raw: string, local: boolean) {
  const url = URL.canParse(raw) ? new URL(raw) : null;
  if (!url) return false;
  const official = url.protocol === "https:" && !url.port && !url.username && !url.password &&
    ["www.mca.gov.in", "mca.gov.in"].includes(url.hostname);
  return (official && /\/form-aoc4\.html\/?$/i.test(url.pathname)) ||
    (local && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname) &&
      url.pathname === "/aoc4-mock.html");
}

export type Aoc4Result = { id: number; status: "filled" | "matching" | "skipped" | "needs_review"; reason?: string };

// This function runs in the browser in both Playwright and the extension.
export async function fillAoc4Draft({ approved, url, mode }: {
  approved: ApprovedAoc4;
  url: string;
  mode: "check" | "fill" | "extension";
}): Promise<Aoc4Result[]> {
  const assisted = mode === "extension";
  const tools = {
    norm(value: string) {
      return value.toLowerCase().replace(/^\s*(?:\(?\d+\s*)?(?:\([a-z0-9]+\)\s*)*/i, "")
        .replace(/[^a-z0-9]+/g, " ").trim();
    },
    date(value: string) {
      const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
      const indian = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(value.trim());
      return iso ? iso[0] : indian ? indian[3] + "-" + indian[2] + "-" + indian[1] : "";
    },
    visible(node: Element) {
      return node.getClientRects().length > 0 && getComputedStyle(node).visibility === "visible" &&
        !node.closest('[hidden],[aria-hidden="true"]');
    },
    labels(node: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement) {
      return [
        node.getAttribute("aria-label") ?? "",
        ...Array.from(node.labels ?? [], (label) => {
          const caption = label.cloneNode(true) as HTMLLabelElement;
          caption.querySelectorAll("input,select,textarea,button").forEach((control) => control.remove());
          return caption.textContent ?? "";
        }),
        ...(node.getAttribute("aria-labelledby") ?? "").split(/\s+/)
          .map((id) => id ? document.getElementById(id)?.textContent ?? "" : ""),
      ].map(tools.norm);
    },
    fields(aliases: string[]) {
      return Array.from(document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input,select,textarea"))
        .filter((node) => tools.visible(node) && tools.labels(node).some((label) => aliases.map(tools.norm).includes(label)));
    },
    identityNodes(aliases: string[], portalId?: string) {
      const found = tools.fields(aliases);
      return portalId && found.some((node) => node.id === portalId)
        ? found.filter((node) => node.id === portalId) : found;
    },
    readIdentity(aliases: string[], portalId?: string) {
      const scoped = tools.identityNodes(aliases, portalId);
      const values = new Set(scoped.map((node) => node.value.trim()).filter(Boolean));
      return values.size === 1 ? [...values][0] : "";
    },
    dateValue(value: string, node: HTMLInputElement | HTMLTextAreaElement) {
      const date = tools.date(value);
      if (node.type === "date") return date;
      if (date && /dd\s*[/ -]?\s*mm\s*[/ -]?\s*yyyy/i.test(node.placeholder + " " + (node.getAttribute("aria-label") ?? ""))) {
        const [year, month, day] = date.split("-");
        return [day, month, year].join("/");
      }
      return "";
    },
    setValue(node: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), "value")?.set?.call(node, value);
      node.dispatchEvent(new Event("input", { bubbles: true }));
      node.dispatchEvent(new Event("change", { bubbles: true }));
    },
  };
  const expected = new Map(approved.fields.map(({ id, value }) => [id, value]));
  const cin = ["Corporate Identity Number (CIN)", "Corporate Identity Number (CIN) of company", "CIN"];
  const companyName = ["Name of the company", "Company name"];
  const cinWidget = "guideContainer-rootPanel-panel-panel-panel1AOC4-panel-panel-panel-guidedropdownlist_co___widget";
  const from = ["Financial year from", "From"];
  const to = ["Financial year to", "To"];
  const periodPrefix = "guideContainer-rootPanel-panel-panel-panel1AOC4-panel_478261092_copy-panel_252196987-";
  const period = [
    { id: 7, labels: from, portalId: periodPrefix + "guidetextbox_copy___widget" },
    { id: 8, labels: to, portalId: periodPrefix + "guidetextbox_copy_673278796___widget" },
  ];
  const results: Aoc4Result[] = [];
  const declarationLabels = ["Resolution number", "Board resolution number", "I am authorised by the Board of Directors of the Company vide resolution number"];
  const declaration = {
    area() {
      const resolution = tools.fields(declarationLabels);
      if (resolution.length !== 1) return null;
      let area = resolution[0].parentElement;
      for (let depth = 0; area && depth < 9; depth++, area = area.parentElement) {
        const headings = Array.from(area.querySelectorAll("h1,h2,h3,h4,legend,p,.guideFieldLabel"));
        if (headings.some((heading) => tools.visible(heading) && tools.norm(heading.textContent ?? "") === "declaration")) {
          return area;
        }
      }
      return null;
    },
  };
  const guard = { issue(allowBlankPeriod = false) {
    if (location.href !== url) return "MCA navigated away. Reopen the draft and check your session before retrying.";
    if (approved.sample && location.protocol === "https:") return "Use sample approvals on the local fixture only.";
    const declarationOpen = declaration.area() !== null;
    const cinInDocument = document.getElementById(cinWidget);
    const visibleCin = tools.readIdentity(cin);
    const currentCin = visibleCin || (declarationOpen && cinInDocument instanceof HTMLInputElement ? cinInDocument.value.trim() : "");
    if (currentCin.toUpperCase() !== approved.cin) {
      return "Select the approved company on the MCA form and wait for the company details to load. The CIN must be visible and match the approval.";
    }
    for (const { id, labels, portalId } of period) {
      const visibleNodes = tools.identityNodes(labels, portalId);
      const retained = document.getElementById(portalId);
      const nodes = !visibleNodes.length && declarationOpen && retained instanceof HTMLInputElement ? [retained] : visibleNodes;
      const approvedDate = tools.date(expected.get(id) ?? "");
      if (!approvedDate || nodes.length !== 1 ||
          (!(allowBlankPeriod && !nodes[0].value.trim()) && tools.date(nodes[0].value) !== approvedDate)) {
        return "The MCA financial-year dates must match the approved filing. Check any existing dates before retrying.";
      }
    }
    return null;
  }, stop(reason: string): Aoc4Result[] {
    if (!assisted) throw new Error(reason);
    return [...results, { id: 0, status: "needs_review", reason }];
  } };
  // A verified CIN allows the extension to prepare blank period fields from this approval.
  const officialForm = location.protocol === "https:" && ["www.mca.gov.in", "mca.gov.in"].includes(location.hostname);
  const canIdentifyCompany = officialForm || (location.protocol === "http:" && location.pathname === "/aoc4-mock.html" &&
    ["localhost", "127.0.0.1"].includes(location.hostname));
  const declarationOnly = declaration.area() !== null && tools.fields(cin).length === 0;
  if (assisted && canIdentifyCompany && location.href === url && (!officialForm || !approved.sample) && approved.companyName && !declarationOnly) {
    const approvedName = tools.norm(approved.companyName);
    const existingCin = tools.fields(cin).map((control) => control.value.trim().toUpperCase()).filter(Boolean);
    const existingName = tools.readIdentity(companyName);
    if (existingCin.some((value) => value !== approved.cin) || (existingName && tools.norm(existingName) !== approvedName)) {
      return guard.stop("MCA already has a different company loaded. The extension left the company fields unchanged.");
    }
    if (!existingName) {
      const candidates = tools.fields(cin).filter((node) => node instanceof HTMLInputElement && node.type === "text" &&
        !node.matches(":disabled,[readonly],[aria-disabled=true]"));
      const input = candidates.find((node) => node.id === cinWidget) ?? (candidates.length === 1 ? candidates[0] : null);
      if (input && !input.value.trim()) {
        input.focus();
        tools.setValue(input, approved.cin);
        input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: approved.cin.at(-1) }));
        results.push({ id: 1, status: "filled" });
      }
      const lookup = {
        verified() {
          return tools.readIdentity(cin).toUpperCase() === approved.cin && tools.norm(tools.readIdentity(companyName)) === approvedName;
        },
        wrongCompany() {
          const selected = tools.readIdentity(companyName);
          return Boolean(selected && tools.norm(selected) !== approvedName);
        },
        selectCompanyResult() {
          const rows = Array.from(document.querySelectorAll<HTMLTableRowElement>("#companyNameCustomTable > tr"))
            .filter((row) => tools.visible(row));
          if (rows.length) {
            const exact = rows.filter((row) => row.cells.length === 2 &&
              tools.norm(row.cells[0].textContent ?? "") === approvedName &&
              row.cells[1].textContent?.trim().toUpperCase() === approved.cin);
            if (exact.length !== 1) return false;
            exact[0].cells[1].click();
            return true;
          }
          const exact = Array.from(document.querySelectorAll<HTMLElement>("[role=option]"))
            .filter((option) => tools.visible(option) && !option.matches(':disabled,[aria-disabled="true"]') &&
              (option.textContent ?? "").toUpperCase().match(/\b[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}\b/g)?.join(" ") === approved.cin &&
              tools.norm((option.textContent ?? "").toLowerCase().replace(approved.cin.toLowerCase(), "")) === approvedName);
          if (exact.length !== 1) return false;
          exact[0].click();
          return true;
        },
        async waitForCompany() {
          for (let attempt = 0; attempt < 32; attempt++) {
            if (location.href !== url || lookup.wrongCompany() || lookup.verified()) return;
            await new Promise((resolve) => setTimeout(resolve, 125));
          }
        },
      };
      if (input && input.value.trim().toUpperCase() === approved.cin && !lookup.verified()) {
        for (let attempt = 0; attempt < 16 && location.href === url && !lookup.verified() && !lookup.wrongCompany(); attempt++) {
          const widget = input.closest('[id$="___guide-item"]');
          const listIds = [input.getAttribute("aria-controls"), input.getAttribute("aria-owns")]
            .flatMap((value) => value?.split(/\s+/) ?? []);
          const lists = [widget, ...listIds.map((id) => document.getElementById(id))].filter((node) => node !== null);
          const suggestions = [...new Set(lists.flatMap((list) => Array.from(list.querySelectorAll<HTMLElement>(
            '[role="option"], .ui-menu-item, [role="listbox"] li',
          ))))].filter((option) => tools.visible(option) && !option.matches('[aria-disabled="true"],:disabled') &&
            (option.textContent ?? "").toUpperCase().match(/\b[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}\b/g)?.join(" ") === approved.cin);
          if (suggestions.length === 1) {
            suggestions[0].click();
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 125));
        }
        if (location.href === url && !lookup.verified() && input.isConnected) input.blur();
      }
      await lookup.waitForCompany();
      if (location.href !== url) return guard.stop("MCA navigated away during company lookup. No filing values were entered.");
      if (lookup.wrongCompany()) return guard.stop("MCA loaded a different company. The extension stopped before filling the draft.");
      if (!lookup.verified()) {
        const selectedResult = lookup.selectCompanyResult();
        if (selectedResult) await lookup.waitForCompany();
        const boxes = tools.fields(["Enter Company Name To find CIN"]);
        const name = boxes.length === 1 ? boxes[0] : null;
        const search = document.querySelector<HTMLButtonElement>("button#autoSearchIcon");
        if (!selectedResult && location.href === url && name instanceof HTMLInputElement && search && tools.visible(search) &&
            !name.matches(":disabled,[readonly],[aria-disabled=true]") && !search.matches(":disabled,[aria-disabled=true]") &&
            (!name.value.trim() || tools.norm(name.value) === approvedName)) {
          name.focus();
          tools.setValue(name, approved.companyName);
          search.click();
          for (let attempt = 0; attempt < 64 && location.href === url && !lookup.verified() && !lookup.wrongCompany(); attempt++) {
            if (lookup.selectCompanyResult()) {
              await lookup.waitForCompany();
              break;
            }
            await new Promise((resolve) => setTimeout(resolve, 125));
          }
        }
      }
      if (location.href !== url) return guard.stop("MCA navigated away during company lookup. No filing values were entered.");
      if (!lookup.verified()) return guard.stop("MCA has not confirmed a single result matching the approved company name and CIN.");
      results.push({ id: 4, status: "matching" });
    }
  }
  const initialIssue = guard.issue(assisted);
  if (initialIssue) return guard.stop(initialIssue);
  if (mode === "check") return [];
  if (assisted && !declarationOnly) {
    const planned = period.map(({ id, labels, portalId }) => {
      const [node] = tools.identityNodes(labels, portalId);
      const value = node instanceof HTMLInputElement && ["text", "date"].includes(node.type)
        ? tools.dateValue(expected.get(id) ?? "", node) : "";
      return { id, node, value };
    });
    if (planned.some(({ node, value }) => !node.value.trim() && (!value || node.matches(":disabled,[readonly],[aria-disabled=true]")))) {
      return guard.stop("MCA has not enabled both approved financial-year date fields for entry yet.");
    }
    for (const { id, node, value } of planned) {
      const issue = guard.issue(true);
      if (issue) return guard.stop(issue);
      if (!node.isConnected) return guard.stop("MCA changed the date controls. Check the dates and retry.");
      if (node.value.trim()) continue;
      node.focus();
      tools.setValue(node, value);
      node.blur();
      await new Promise((resolve) => setTimeout(resolve, 150));
      if (tools.date(node.value) !== tools.date(expected.get(id) ?? "")) {
        return guard.stop("MCA did not retain the approved date. Review the financial-year fields before retrying.");
      }
      results.push({ id, status: "filled" });
    }
    const issue = guard.issue();
    if (issue) return guard.stop(issue);
  }

  const agmScope = "guideContainer-rootPanel-panel-panel-panel1AOC4-panel_2074267803_cop_606137638-panel_478261092_copy-";
  const auditorScope = "guideContainer-rootPanel-panel-panel-panel2AOC4-panel_1603825367-";
  const balanceRows: [number, string][] = [
    [78, "Share capital"], [79, "Reserves and surplus"], [80, "Money received against share warrants"],
    [81, "Share application money pending allotment"], [82, "Long term borrowings"], [83, "Deferred tax liabilities (net)"],
    [84, "Other long-term liabilities"], [85, "Long term provisions"], [86, "Short term borrowings"],
    [87, "Total outstanding dues of micro enterprises and small enterprises"],
    [88, "Total outstanding dues of creditors other than micro enterprises and small enterprises"],
    [89, "Other current liabilities"], [90, "Short term provisions"], [92, "Property Plant and Equipment"],
    [93, "Intangible assets"], [94, "Capital work-in-progress"], [95, "Intangible assets under development"],
    [96, "Non-current investments"], [97, "Deferred tax assets (net)"], [98, "Long-term loans and advances"],
    [99, "Other non-current assets"], [100, "Current investments"], [101, "Inventories"], [102, "Trade receivables"],
    [103, "Cash and cash equivalents"], [104, "Short-term loans and advances"], [105, "Other current assets"],
  ];
  type Entry = { id: number; labels: string[]; kind: "date" | "select" | "radio" | "text" | "amount"; parent?: [number, string]; groupId?: string; scope?: string; currentBalanceColumn?: boolean; declaration?: boolean; signatory?: { tableId: string; row: number; column: number; dinId: number; heading: string } };
  const signatoryTables = [
    { tableId: "guideContainer-rootPanel-panel-panel-panel1AOC4-panel_2074267803-panel_478261092_copy_1688980105-table___guide-item-container", heading: "Date of signing of financial statements", dinIds: [13, 17] },
    { tableId: "guideContainer-rootPanel-panel-panel-panel1AOC4-panel_2074267803_cop-panel_478261092_copy-table___guide-item-container", heading: "Date of signing of Board's Report", dinIds: [22, 26] },
  ].map(({ tableId, heading, dinIds }) => dinIds.flatMap((dinId, index) => [0, 1, 2, 5].map((column, offset): Entry => ({
    id: dinId + offset, labels: [], kind: column === 5 ? "date" : column === 2 ? "select" : "text",
    signatory: { tableId, row: index + 1, column, dinId, heading },
  }))));
  const mapping: Entry[] = [
    { id: 6, labels: ["E-mail ID of the company", "Email ID of the company", "Company email"], kind: "text" },
    { id: 9, labels: ["Date of Board of directors' meeting in which financial statements are approved", "Board approval of statements"], kind: "date" },
    { id: 10, labels: ["Nature of financial statements"], kind: "select" },
    ...signatoryTables[0],
    { id: 21, labels: ["Date of Board of directors' meeting in which boards' report referred under section 134 was approved"], kind: "date" },
    ...signatoryTables[1],
    { id: 30, labels: ["Date of signing of reports on the financial statements by the auditors"], kind: "date" },
    { id: 31, labels: ["Whether annual general meeting (AGM) held", "AGM held"], kind: "radio", groupId: agmScope + "guideradiobutton___guide-item" },
    { id: 32, labels: ["If yes, date of AGM", "Date of AGM", "AGM date"], kind: "date", parent: [31, "yes"] },
    { id: 33, labels: ["Due date of AGM", "AGM due date"], kind: "date" },
    { id: 34, labels: ["Whether any extension for AGM granted", "AGM extension granted"], kind: "radio", groupId: agmScope + "guideradiobutton_cop___guide-item" },
    { id: 35, labels: ["SRN of GNL-1"], kind: "text", parent: [34, "yes"] },
    { id: 36, labels: ["Due date of AGM after grant of extension"], kind: "date", parent: [34, "yes"] },
    { id: 37, labels: ["Reasons for not holding the annual general meeting", "Reason AGM not held"], kind: "text", parent: [31, "no"] },
    { id: 38, labels: ["Whether the company is a subsidiary company as defined under clause (87) of section 2"], kind: "radio" },
    { id: 39, labels: ["CIN/any other registration number of the holding company, if applicable"], kind: "text", parent: [38, "yes"] },
    { id: 40, labels: ["Name of the holding company"], kind: "text", parent: [38, "yes"] },
    { id: 42, labels: ["Whether the company has a subsidiary company, associate company or joint venture", "Has subsidiary, associate or JV"], kind: "radio" },
    { id: 43, labels: ["SRN of Form ADT-1"], kind: "text", scope: auditorScope },
    { id: 44, labels: ["Number of Auditors"], kind: "amount", scope: auditorScope },
    { id: 45, labels: ["Income-tax PAN of auditor or auditor’s firm"], kind: "text", scope: auditorScope },
    { id: 46, labels: ["Category of auditor"], kind: "radio", groupId: auditorScope + "panel-guideradiobutton___guide-item" },
    { id: 47, labels: ["Membership number of auditor or auditor’s firm’s registration number"], kind: "text", scope: auditorScope },
    { id: 48, labels: ["Name of the auditor or auditor’s firm"], kind: "text", scope: auditorScope },
    { id: 49, labels: ["Address Line 1"], kind: "text", scope: auditorScope },
    { id: 50, labels: ["Address Line 2"], kind: "text", scope: auditorScope },
    { id: 51, labels: ["Country"], kind: "select", scope: auditorScope },
    { id: 52, labels: ["Pin Code/Zip Code"], kind: "text", scope: auditorScope },
    { id: 53, labels: ["Area/Locality"], kind: "select", scope: auditorScope },
    { id: 54, labels: ["City"], kind: "text", scope: auditorScope },
    { id: 55, labels: ["District"], kind: "text", scope: auditorScope },
    { id: 56, labels: ["State/UT"], kind: "text", scope: auditorScope },
    { id: 57, labels: ["Name of the member", "i Name of the member"], kind: "text", scope: auditorScope },
    { id: 58, labels: ["Membership number", "ii Membership number"], kind: "text", scope: auditorScope },
    { id: 59, labels: ["Type of industry", "Note: In case the type of industry is other than Banking or Power or Insurance or NBFC, then select Commercial and Industrial (C&I)"], kind: "select" },
    { id: 61, labels: ["Whether consolidated financial statements required or not", "Consolidated financial statements required"], kind: "radio", groupId: "guideContainer-rootPanel-panel-panel-panel2AOC4-panel_2074267803_cop_1118870191-guideradiobutton___guide-item" },
    ...balanceRows.map(([id, label]) => ({ id, labels: [label], kind: "amount" as const, currentBalanceColumn: true })),
    { id: 91, labels: ["Total equity and liabilities (current year)"], kind: "amount" },
    { id: 106, labels: ["Total assets (current year)"], kind: "amount" },
    { id: 404, labels: declarationLabels, kind: "text", declaration: true },
    { id: 405, labels: ["Date of Board resolution", "Board resolution date", "Dated"], kind: "date", declaration: true },
    { id: 406, labels: ["Designation"], kind: "select", declaration: true },
    { id: 407, labels: ["Director identification number", "DIN", "Director identification number of the director or PAN of the Interim Resolution Professional (IRP) or Resolution Professional (RP) or Liquidator"], kind: "text", declaration: true },
  ];
  const confirmed = new Set<number>();
  const declarationOpen = declaration.area() !== null;
  for (const entry of mapping) {
    if (declarationOnly && !entry.declaration) continue;
    if (entry.id === 6 && location.protocol === "https:") continue;
    if ([91, 106].includes(entry.id) && officialForm) {
      if (expected.has(entry.id)) results.push({ id: entry.id, status: "skipped", reason: "No verified editable MCA total identified. The portal total was left untouched." });
      continue;
    }
    const value = expected.get(entry.id);
    if (value === undefined) continue;
    const declarationArea = entry.declaration ? declaration.area() : null;
    if (entry.declaration && !declarationArea) {
      results.push({ id: entry.id, status: "skipped", reason: "Available when MCA opens Attachment & Declaration." });
      continue;
    }
    const issue = guard.issue();
    if (issue) return guard.stop(issue);
    if (entry.parent && (!confirmed.has(entry.parent[0]) || tools.norm(expected.get(entry.parent[0]) ?? "") !== entry.parent[1])) {
      results.push({ id: entry.id, status: "skipped", reason: "Conditional field. Check the parent answer first." });
      continue;
    }
    const aliases = entry.labels.map(tools.norm);
    let target: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    let selection: string;
    if (entry.kind === "radio") {
      const knownGroup = entry.groupId ? document.getElementById(entry.groupId) : null;
      const groups = knownGroup && tools.visible(knownGroup) ? [knownGroup] : Array.from(document.querySelectorAll("fieldset,[role=radiogroup]")).filter((group) => {
        const legend = group.querySelector(":scope > legend")?.textContent ?? "";
        const labelIds = (group.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean);
        const parts = [legend, group.getAttribute("aria-label") ?? "", ...labelIds.map((id) => document.getElementById(id)?.textContent ?? "")];
        return tools.visible(group) && parts.some((part) => aliases.includes(tools.norm(part)));
      });
      const options = groups.length === 1 ? Array.from(groups[0].querySelectorAll<HTMLInputElement>("input[type=radio]")).filter(tools.visible) : [];
      const answer = tools.norm(value);
      const matches = ["yes", "no", "not applicable", "individual", "auditor s firm"].includes(answer)
        ? options.filter((option) => tools.labels(option).includes(answer) || tools.norm(option.value) === answer)
        : [];
      if (matches.length !== 1 || !matches[0].name || options.some((option) => option.name !== matches[0].name) ||
          Array.from(document.querySelectorAll<HTMLInputElement>("input[type=radio]")).some((option) =>
            option.name === matches[0].name && option.form === matches[0].form && !groups[0].contains(option))) {
        results.push({ id: entry.id, status: "needs_review", reason: "Radio group or approved option could not be uniquely matched." });
        continue;
      }
      if (matches[0].checked) {
        confirmed.add(entry.id);
        results.push({ id: entry.id, status: "matching" });
        continue;
      }
      if (matches[0].matches(":disabled")) {
        results.push({ id: entry.id, status: "skipped", reason: "MCA controls this answer or the question is inactive." });
        continue;
      }
      if (options.some((option) => option.checked)) {
        results.push({ id: entry.id, status: "needs_review", reason: "The draft already has a different selection." });
        continue;
      }
      target = matches[0];
      target.click();
      await new Promise((resolve) => setTimeout(resolve, 150));
      const issueAfterRadio = guard.issue();
      if (issueAfterRadio) return guard.stop(issueAfterRadio);
      if (matches[0].isConnected && matches[0].checked) confirmed.add(entry.id);
    } else {
      let signatoryTarget: HTMLInputElement | HTMLSelectElement | undefined;
      if (entry.signatory) {
        const { tableId, row, column, dinId, heading } = entry.signatory;
        const table = document.getElementById(tableId);
        const header = table instanceof HTMLTableElement ? table.rows[0] : undefined;
        const targetRow = table instanceof HTMLTableElement ? table.rows[row] : undefined;
        const approvedDin = expected.get(dinId)?.trim().toUpperCase() ?? "";
        if (!(table instanceof HTMLTableElement) || !header || !targetRow ||
            !/din/.test(tools.norm(header.cells[0]?.textContent ?? "")) ||
            tools.norm(header.cells[2]?.textContent ?? "") !== "designation" ||
            tools.norm(header.cells[5]?.textContent ?? "") !== tools.norm(heading) ||
            !/^(?:\d{8}|[A-Z]{5}\d{4}[A-Z])$/.test(approvedDin)) {
          results.push({ id: entry.id, status: "skipped", reason: "The expected signatory table or an approved DIN/PAN is unavailable." });
          continue;
        }
        const dinInput = targetRow.cells[0]?.querySelector<HTMLInputElement>("input");
        const nameInput = targetRow.cells[1]?.querySelector<HTMLInputElement>("input");
        if (column === 0 && Array.from(table.rows).slice(1).some((other) => other !== targetRow &&
            other.cells[0]?.querySelector<HTMLInputElement>("input")?.value.trim().toUpperCase() === approvedDin)) {
          results.push({ id: entry.id, status: "needs_review", reason: "This DIN/PAN is already entered in another row." });
          continue;
        }
        if (column !== 0) {
          for (let attempt = 0; attempt < 12 && nameInput && !nameInput.value.trim() && location.href === url; attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 125));
          }
          const approvedName = expected.get(dinId + 1);
          const matchesName = Boolean(nameInput?.value.trim()) && (!approvedName || tools.norm(nameInput!.value) === tools.norm(approvedName));
          if (!dinInput?.isConnected || dinInput.value.trim().toUpperCase() !== approvedDin || !matchesName) {
            results.push({ id: entry.id, status: "skipped", reason: "MCA has not confirmed the approved signatory in this row." });
            continue;
          }
          if (column === 1) {
            results.push({ id: entry.id, status: "matching", reason: "Name populated by MCA." });
            continue;
          }
        }
        const controls = Array.from(targetRow.cells[column]?.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input:not([type=hidden]),select") ?? []).filter(tools.visible);
        if (controls.length === 1) signatoryTarget = controls[0];
      }
      const matches = entry.signatory ? (signatoryTarget ? [signatoryTarget] : []) : tools.fields(entry.labels.flatMap((label) => [label, label + " (DD/MM/YYYY)"]))
        .filter((node) => !entry.declaration || declarationArea?.contains(node))
        .filter((node) => !entry.scope || node.id.startsWith(entry.scope))
        .filter((node) => {
          if (!entry.currentBalanceColumn) return true;
          const cell = node.closest("td,th");
          const table = cell?.closest("table");
          if (!(cell instanceof HTMLTableCellElement) || !(table instanceof HTMLTableElement) ||
              !node.id.startsWith("guideContainer-rootPanel-panel-panel-panel3AOC4-panel_2074267803_cop_1947944060-")) return false;
          const headers = Array.from(table.rows).slice(0, 3).flatMap((row) => Array.from(row.cells)).filter((header) =>
            /current reporting period/i.test([header.textContent, ...Array.from(header.querySelectorAll("input"), (input) =>
              tools.labels(input).join(" "))].join(" ")),
          );
          return headers.length === 1 && headers[0].colSpan === 1 && headers[0].cellIndex === cell.cellIndex &&
            Array.from(cell.parentElement?.children ?? []).every((sibling) => sibling instanceof HTMLTableCellElement && sibling.colSpan === 1) &&
            Array.from(headers[0].parentElement?.children ?? []).every((sibling) => sibling instanceof HTMLTableCellElement && sibling.colSpan === 1);
        });
      if (matches.length === 1 && matches[0].matches(":disabled,[readonly],[aria-disabled=true]")) {
        results.push({ id: entry.id, status: "skipped", reason: "MCA controls this field or the field is inactive." });
        continue;
      }
      if (matches.length !== 1) {
        results.push({ id: entry.id, status: "needs_review", reason: "Expected one visible editable control." });
        continue;
      }
      target = matches[0];
      if (entry.kind === "select" && target instanceof HTMLSelectElement && !target.multiple) {
        const normalizeOption = (label: string) => tools.norm(label).replace(/ and /g, " ");
        const approvedLabels = [normalizeOption(value), normalizeOption(value + " financial statements")];
        const matches = Array.from(target.options).filter((option) => !option.disabled && option.value && approvedLabels.includes(normalizeOption(option.label)));
        selection = matches.length === 1 ? matches[0].value : "";
      } else if (entry.kind === "date" && target instanceof HTMLInputElement && ["date", "text"].includes(target.type)) {
        selection = tools.dateValue(value, target);
      } else if (entry.kind === "amount" && target instanceof HTMLInputElement && ["number", "text"].includes(target.type)) {
        selection = /^-?\d+(?:\.\d+)?$/.test(value) ? value : "";
      } else {
        selection = entry.kind === "text" && target instanceof HTMLInputElement && ["text", "email"].includes(target.type) ? value : "";
      }
      if (!selection || (target.value.trim() && target.value !== selection)) {
        results.push({ id: entry.id, status: "needs_review", reason: "Control or option is unsupported, or the draft already has a different value." });
        continue;
      }
      if (target.value === selection) {
        results.push({ id: entry.id, status: "matching" });
        continue;
      }
      if (entry.kind === "date" || entry.signatory?.column === 0) target.focus();
      tools.setValue(target, selection);
      if (entry.kind === "date" || entry.signatory?.column === 0) target.blur();
      await new Promise((resolve) => setTimeout(resolve, 150));
      const issueAfterValue = guard.issue();
      if (issueAfterValue) return guard.stop(issueAfterValue);
      if (target.isConnected && target.value === selection) confirmed.add(entry.id);
    }
    results.push(confirmed.has(entry.id) ? { id: entry.id, status: "filled" }
      : { id: entry.id, status: "needs_review", reason: "The portal did not retain the value." });
  }
  const portalPrefills = new Set([1, 2, 3, 4, 5]);
  if (location.protocol === "https:") portalPrefills.add(6);
  const mapped = new Set([7, 8, ...portalPrefills, ...mapping.map(({ id }) => id)]);
  for (const id of expected.keys()) {
    if (!mapped.has(id)) results.push({ id, status: "skipped", reason: "Requires manual review or a verified control mapping." });
  }
  if (officialForm && !declarationOpen && Array.from(document.querySelectorAll("button")).some((button) =>
    tools.visible(button) && !button.matches(":disabled,[aria-disabled=true]") && tools.norm(button.textContent ?? "") === "save")) {
    results.push({ id: -1, status: "skipped", reason: "MCA requires Save to unlock the next section. Save the draft yourself, then run Autofill again. Upload attachments manually." });
  }
  return results;
}
