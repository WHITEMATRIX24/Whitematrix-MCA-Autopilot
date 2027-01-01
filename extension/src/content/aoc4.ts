import { AOC4_IDS } from "./aoc4-ids.js";
import { AOC4_MAP, CIN_NAMES } from "./aoc4-map.js";

export interface Aoc4Snapshot {
  companyName: string;
  companyCin: string;
  financialYear: string;
  formType: string;
  formVersion: string;
  fields: Array<{
    id: number;
    label: string;
    status: string;
    selectedValue: string | null;
    candidates: Array<{ value?: string | null; unit?: string | null }>;
  }>;
}
export interface Aoc4Item { id: number; label: string; reason?: string }
export interface Aoc4Report {
  filled: Aoc4Item[];
  alreadyCorrect: Aoc4Item[];
  /** Left alone: needs a person, with the reason. */
  attention: Aoc4Item[];
  /** On a part of the form that is not open. */
  notOnPage: Aoc4Item[];
  /** Approved, but not matched to a box on this form. */
  byHand: Aoc4Item[];
}
type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export const AOC4_FORM_VERSION = "v3-2025.07";
const SCALED = /hundred|thousand|lakh|lac|million|crore|billion/i;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const clean = (s?: string | null) => (s ?? "").replace(/\s+/g, " ").trim();

/** The approved value as the portal expects it: plain digits, everything else untouched. */
export function portalValue(raw: string): string {
  const text = raw.trim();
  const number = text.replace(/^(?:INR|Rs\.?|₹)\s*/i, "").replace(/^\((.+)\)$/, "-$1");
  return /^-?(\d+|\d{1,3}(,\d{2,3})+)(\.\d+)?$/.test(number) ? number.replaceAll(",", "") : text;
}
const isoDate = (text: string) => text.replace(/^(\d{2})[/.-](\d{2})[/.-](\d{4})$/, "$3-$2-$1");
/** Same value, different formatting: 1,00,000.00 = 100000 and 31/03/2026 = 2026-03-31. Leading zeros matter (DIN). */
const canonical = (raw: string) => {
  const text = isoDate(portalValue(clean(raw)).toLowerCase().replaceAll("’", "'"));
  return /^-?\d+\.\d+$/.test(text) ? text.replace(/\.?0+$/, "") : text;
};
const same = (a: string, b: string) => canonical(a) === canonical(b);

const isRadio = (el: Control): el is HTMLInputElement => el.type === "radio";
/** MCA's ids are long paths in which unnamed levels are just "panel", so runs of those are shortened to "p". */
const shortId = (id: string) => id.replace(/^guideContainer-rootPanel-/, "").replace(/(^|-)panel(-panel)*(?=-)/g, "$1p")
  .replace(/^p-/, "").replace(/__(-\d+)?_widget$/, "");
/** The name in MCA's HTML, also after the page's scripts have replaced it. */
const nameOf = (el: Control) => AOC4_IDS[shortId(el.id)] ?? el.name;
const byName = (doc: Document, name: string) =>
  [...doc.querySelectorAll<Control>("input,select,textarea")].filter((el) => nameOf(el) === name);
/** Styled radios are often invisible themselves, so their field decides. */
const visible = (el: Control) =>
  ((isRadio(el) && el.closest(".guideFieldNode")) || el).checkVisibility({ visibilityProperty: true });
const locked = (el: Control) => el.matches(":disabled,[readonly],[aria-disabled=true],[aria-readonly=true]");

function find(doc: Document, id: number): Control[] {
  const [name, row] = AOC4_MAP[id].split("#");
  const found = byName(doc, name).filter(visible);
  return row === undefined ? found : found.slice(Number(row), Number(row) + 1);
}
const radioLabel = (el: HTMLInputElement) => clean(el.labels?.[0]?.textContent) || clean(el.getAttribute("aria-label"));

function read(found: Control[]): string {
  const el = found[0];
  if (isRadio(el)) {
    const chosen = (found as HTMLInputElement[]).find((r) => r.checked);
    return chosen ? radioLabel(chosen) : "";
  }
  if (!(el instanceof HTMLSelectElement)) return clean(el.value);
  const text = clean(el.selectedOptions[0]?.textContent);
  return !el.value || /^(-+|(please )?select\b.*)$/i.test(text) ? "" : text;
}

function setValue(el: Control, value: string) {
  el.dispatchEvent(new FocusEvent("focus"));
  // The prototype setter, so that the page's own scripts notice the change.
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
  for (const type of ["input", "change"]) el.dispatchEvent(new Event(type, { bubbles: true }));
  el.dispatchEvent(new FocusEvent("blur"));
  el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
}

/** Returns why the value could not be entered, if it could not. */
function write(found: Control[], value: string): string | undefined {
  const el = found[0];
  if (isRadio(el) || el instanceof HTMLSelectElement) {
    const names = isRadio(el)
      ? (found as HTMLInputElement[]).map((r) => [radioLabel(r)])
      : [...el.options].map((o) => [clean(o.textContent), o.value]);
    const matches = names.flatMap((n, i) => (n.some((x) => x && same(x, value)) ? [i] : []));
    if (matches.length !== 1) return "not one of the portal's choices";
    if (isRadio(el)) found[matches[0]].click();
    else setValue(el, el.options[matches[0]].value);
    return;
  }
  let text = portalValue(value);
  const iso = isoDate(text);
  if (el.type === "date") text = iso;
  // shortcut: a date in a plain text box is typed DD/MM/YYYY, confirm on the first signed-in run
  else if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) text = iso.split("-").reverse().join("/");
  const limit = el.maxLength;
  if (limit > 0 && text.length > limit) return `longer than the ${limit} characters allowed`;
  const probe = el.cloneNode() as typeof el;
  probe.value = text;
  if (probe.value !== text) return "not in a format the portal accepts";
  setValue(el, text);
}

function checkTarget(doc: Document, snapshot: Aoc4Snapshot, values: Map<number, string>, report: Aoc4Report) {
  // The wrong company or year must stop everything before the first change. Later parts keep these boxes in the page, hidden.
  const cins = CIN_NAMES.flatMap((name) => byName(doc, name)).map((el) => read([el])).filter(Boolean);
  if (!cins.length) throw new Error("Choose the company's CIN on the portal first.");
  if (!cins.every((cin) => same(cin, snapshot.companyCin))) throw new Error("The form is open for a different company.");
  const start = Number(snapshot.financialYear.slice(0, 4));
  for (const [id, date] of [[7, `${start}-04-01`], [8, `${start + 1}-03-31`]] as const) {
    const boxes = byName(doc, AOC4_MAP[id]);
    const shown = boxes.map((el) => read([el])).filter(Boolean);
    // Documents do not always state both dates, but every approved filing has its year (1 April to 31 March).
    if (shown.some((text) => !same(text, values.get(id) ?? date))) throw new Error("The form is open for a different financial year.");
    if (!values.has(id) && !shown.length && boxes.some(visible))
      report.attention.push({ id, label: id === 7 ? "Financial year from" : "Financial year to", reason: "not in the approved filing" });
  }
}

/**
 * Fills the open part of MCA's AOC-4 form from a filing with final CA approval.
 * Only names in AOC4_MAP are touched, so never the login, CAPTCHA, OTP, DSC, attachments, declaration, Save or Submit.
 */
export async function fillAoc4(doc: Document, snapshot: Aoc4Snapshot, settle = 600, trial = false): Promise<Aoc4Report> {
  const values = new Map(snapshot.fields.flatMap((f) => (f.selectedValue?.trim() ? [[f.id, f.selectedValue] as const] : [])));

  const report: Aoc4Report = { filled: [], alreadyCorrect: [], attention: [], notOnPage: [], byHand: [] };
  if (!trial) checkTarget(doc, snapshot, values, report);

  let waiting: Array<Aoc4Item & { value: string }> = [];
  for (const { id, label, status, candidates } of snapshot.fields) {
    const value = values.get(id);
    if (!value || id === 1) continue;
    const unit = candidates.find((c) => c.value === value && SCALED.test(c.unit ?? ""))?.unit;
    if (!AOC4_MAP[id]) report.byHand.push({ id, label });
    else if (status === "conflicting_information") report.attention.push({ id, label, reason: "sources disagree" });
    else if (unit && /\d/.test(value)) report.attention.push({ id, label, reason: `approved in ${unit}, the portal needs full rupees` });
    else waiting.push({ id, label, value });
  }

  // An answer can reveal or unlock more boxes, so go round until nothing new appears.
  const check: typeof waiting = [];
  const written = new Set<number>();
  for (let before = Infinity; waiting.length && waiting.length < before; ) {
    before = waiting.length;
    const later: typeof waiting = [];
    for (const field of waiting) {
      const { value, ...item } = field;
      const found = find(doc, field.id);
      if (!found.length) { later.push(field); continue; }
      const shown = read(found);
      if (shown && same(shown, value)) report.alreadyCorrect.push(item);
      else if (found.length > 1 && !isRadio(found[0])) report.attention.push({ ...item, reason: "the portal shows more than one box for this" });
      else if (found.some(locked)) later.push(field);
      // Portals prefill empty amounts with 0.
      else if (shown && canonical(shown) !== "0") report.attention.push({ ...item, reason: "the portal already shows something else" });
      else {
        const reason = write(found, value);
        if (reason) report.attention.push({ ...item, reason });
        else { written.add(field.id); check.push(field); }
      }
    }
    waiting = later;
    if (waiting.length < before) await wait(settle);
  }
  for (const field of waiting) {
    if (find(doc, field.id).length) check.push(field); // Still locked, but the portal may have worked it out itself.
    else report.notOnPage.push({ id: field.id, label: field.label });
  }

  // Read everything back last: the portal's scripts can change or clear a box after it was filled.
  for (const { value, ...item } of check) {
    const found = find(doc, item.id);
    const kept = found.length > 0 && same(read(found), value);
    if (kept) (written.has(item.id) ? report.filled : report.alreadyCorrect).push(item);
    else report.attention.push({ ...item, reason: written.has(item.id) ? "the portal changed or cleared it" : !found.length || !read(found) ? "locked by the portal" : "locked by the portal and different from the approved value" });
  }
  return report;
}

/** Random values for every empty box in AOC4_MAP that shows, locked ones too in case an answer unlocks them. Only the portal test build uses this. */
export function trialFields(doc: Document): Aoc4Snapshot["fields"] {
  const digits = (length: number) => String(Math.floor((1 + Math.random() * 9) * 10 ** (length - 1)));
  return Object.keys(AOC4_MAP).map(Number).flatMap((id) => {
    const found = find(doc, id);
    const el = found[0];
    if (!el || read(found)) return [];
    // An SRN makes the portal look up another filing, so none is invented.
    if (/srn/i.test(nameOf(el))) return [];
    const value = id === 7 ? "2025-04-01" : id === 8 ? "2026-03-31" : isRadio(el) ? radioLabel(el)
      : el instanceof HTMLSelectElement ? clean([...el.options].find((o) => o.value && !/^(-+|(please )?select\b.*)$/i.test(clean(o.textContent)))?.textContent)
      : el.type === "date" || /dd.mm.yyyy/i.test(el.getAttribute("placeholder") ?? "") || el.closest(".guidedatepicker") ? "2026-08-25"
      : /e-?mail/i.test(nameOf(el)) ? "test@example.com"
      : digits(el.maxLength === 18 ? 5 : 1);
    const label = clean(el.closest(".guideFieldNode")?.querySelector(".guideFieldLabel, label")?.textContent) || el.name;
    return value ? [{ id, label, status: "approved", selectedValue: value, candidates: [] }] : [];
  });
}

/** Names, never values, of visible boxes that AOC4_MAP does not know, to compare the live page with the map. Portal test build only. */
export function unknownBoxes(doc: Document): Aoc4Report["attention"] {
  const known = new Set(Object.values(AOC4_MAP).map((name) => name.split("#")[0]));
  const seen = new Set<string>();
  return [...doc.querySelectorAll<Control>("input,select,textarea")].flatMap((el, i) => {
    const holdsCin = /^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/i.test(clean(el.value));
    const key = `name "${el.name}", id "${el.id}"`;
    if (known.has(nameOf(el)) || seen.has(el.name || key) || !visible(el) || (!holdsCin && (locked(el) || el.value && !isRadio(el)))) return [];
    seen.add(el.name || key);
    const found = clean(el.closest(".guideFieldNode")?.querySelector(".guideFieldLabel, label")?.textContent);
    return [{ id: -1 - i, label: found || "Unlabelled box", reason: `${holdsCin ? "CIN shown here" : "not recognised"}: ${key}` }];
  }).sort((a, b) => Number(b.reason.startsWith("CIN")) - Number(a.reason.startsWith("CIN")));
}
