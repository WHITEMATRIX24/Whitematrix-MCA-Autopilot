import type { DomFieldMapping } from "@mca-autopilot/schemas";

export interface AutofillReport {
  filled: string[];
  skipped: string[];
  unmatched: string[];
  ambiguous: string[];
  pausedForReview: boolean;
}

const SENSITIVE_ATTR_RE = /(captcha|otp|one.time.code|password|dsc|signature|declaration|pin)/i;

function setNativeValue(
  element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
  value: string,
): void {
  const proto =
    element instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;

  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  if (descriptor?.set) {
    descriptor.set.call(element, value);
  } else {
    element.value = value;
  }

  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
  element.dispatchEvent(new Event("blur", { bubbles: true }));
}

function isWritable(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): boolean {
  if (el.value !== "" || el.matches(":disabled") ||
      ("readOnly" in el && el.readOnly) ||
      el.closest("[hidden],[inert],[aria-hidden=true],[aria-disabled=true],[aria-readonly=true]") ||
      !el.getClientRects().length) return false;
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = el.ownerDocument.defaultView?.getComputedStyle(node);
    if (style && (style.display === "none" || ["hidden","collapse"].includes(style.visibility) ||
        style.opacity === "0" || style.contentVisibility === "hidden")) return false;
  }
  return ["text","number","email","tel","date","textarea","select-one"].includes(el.type);
}

function isUnsafeElement(el: Element): boolean {
  if (el instanceof HTMLInputElement) {
    const t = el.type.toLowerCase();
    if (t === "file" || t === "password" || t === "submit" || t === "button" || t === "hidden") {
      return true;
    }
  }
  if (el instanceof HTMLButtonElement) {
    return true;
  }

  const descriptor = [
    el.getAttribute("id"),
    el.getAttribute("name"),
    el.getAttribute("placeholder"),
    el.getAttribute("aria-label"),
    el.getAttribute("autocomplete"),
    ...(el.getAttribute("aria-labelledby") ?? "").split(/\s+/).map(id=>el.ownerDocument.getElementById(id)?.textContent),
    ...(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement
      ? Array.from(el.labels ?? [], label=>label.textContent) : []),
  ]
    .filter(Boolean)
    .join(" ");

  return SENSITIVE_ATTR_RE.test(descriptor);
}

// Conservative semantic fallback for verified local fixtures only.
const normalizeLabel = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const fieldAliases: Record<string, string[]> = {
  cin: ["Corporate Identity Number", "Corporate Identification Number", "Corporate Identity Number (CIN) of company", "1 (a) Corporate Identity Number (CIN) of company"],
  din: ["Director Identification Number"],
  companyName: ["Name of company", "Name of the company"],
  directorName: ["Name of director", "Name of the director"],
  directorEmail: ["Director email address", "Email address of director"],
  effectiveDate: ["Effective date of appointment or cessation"],
};

function semanticMatches(doc: Document, scope: ParentNode, field: DomFieldMapping): Element[] {
  const names = new Set([field.fieldKey, field.fieldLabel, ...(fieldAliases[field.fieldKey] ?? [])].map(normalizeLabel));
  return Array.from(scope.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input,select,textarea")).filter(el => {
    const referenced = (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).map(id => doc.getElementById(id)?.textContent ?? "");
    const labels = [el.id, el.name, el.getAttribute("aria-label") ?? "", ...referenced,
      ...Array.from(el.labels ?? [], label => label.textContent ?? "")];
    return labels.some(label => names.has(normalizeLabel(label)));
  });
}

/**
 * Populates visible, non-manual MCA form fields on the active page.
 * - Never touches file, password, submit, CAPTCHA, OTP, DSC, or manualOnly fields.
 * - Pauses (skips) if a selector matches multiple elements (ambiguous identification).
 * - Never logs field values or sensitive data.
 */
export function fillFormFields(
  doc: Document,
  fields: DomFieldMapping[],
  verifiedValues: Record<string, string>,
  scope: ParentNode = doc,
  semanticFallback = false,
  liveSemanticOnly = false,
): AutofillReport {
  const filled: string[] = [];
  const skipped: string[] = [];
  const unmatched: string[] = [];
  const ambiguous: string[] = [];

  const allowSemantic = semanticFallback && (liveSemanticOnly || ["localhost", "127.0.0.1"].includes(doc.location.hostname));
  const semantic = new Map(fields.map(field => [field.fieldKey, allowSemantic ? semanticMatches(doc, scope, field) : []]));
  const claimed = new Set<Element>();
  for (const field of fields) {
    if (field.manualOnly || field.inputType === "file") {
      skipped.push(field.fieldKey);
      continue;
    }

    const value = verifiedValues[field.fieldKey];
    if (value === undefined || value === null || value === "") {
      skipped.push(field.fieldKey);
      continue;
    }

    let matched: Element | null = null;
    let isAmbiguous = false;

    for (const selector of liveSemanticOnly ? [] : field.selectors) {
      const matches = scope.querySelectorAll(selector);
      if (matches.length > 1) {
        isAmbiguous = true;
        break;
      }
      if (matches.length === 1) {
        matched = matches[0];
        break;
      }
    }

    if (allowSemantic) {
      const candidates = semantic.get(field.fieldKey) ?? [];
      if (candidates.length > 1 || (matched && candidates.length === 1 && candidates[0] !== matched)) isAmbiguous = true;
      if (!matched && candidates.length === 1) matched = candidates[0];
      if (matched && (claimed.has(matched) || fields.some(other => other.fieldKey !== field.fieldKey &&
        ((semantic.get(other.fieldKey) ?? []).includes(matched!) || (!liveSemanticOnly && other.selectors.some(selector => Array.from(scope.querySelectorAll(selector)).includes(matched!))))))) isAmbiguous = true;
    }
    if (isAmbiguous) {
      ambiguous.push(field.fieldKey);
      continue;
    }

    if (!matched) {
      unmatched.push(field.fieldKey);
      continue;
    }

    if (
      isUnsafeElement(matched) ||
      !(
        matched instanceof HTMLInputElement ||
        matched instanceof HTMLSelectElement ||
        matched instanceof HTMLTextAreaElement
      ) || !isWritable(matched)
    ) {
      skipped.push(field.fieldKey);
      continue;
    }

    const probe = matched.cloneNode(true) as typeof matched;
    probe.value = value;
    if (probe.value !== value || !probe.checkValidity() ||
        ("maxLength" in matched && matched.maxLength >= 0 && value.length > matched.maxLength)) {
      skipped.push(field.fieldKey);
      continue;
    }
    claimed.add(matched);
    setNativeValue(matched, value);
    (matched.value === value ? filled : skipped).push(field.fieldKey);
  }

  return {
    filled,
    skipped,
    unmatched,
    ambiguous,
    pausedForReview: ambiguous.length > 0 || unmatched.length > 0,
  };
}

export function fillReviewedValue(doc: Document, key: string, label: string, value: string) {
  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const names = [key,label].map(normalize).filter(Boolean);
  const matches = Array.from(doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")).filter(el => {
    const attributes = [el.id, el.name, el.getAttribute("aria-label") ?? "",
      ...Array.from(el.labels ?? [], l => l.textContent ?? "")];
    return attributes.some(a => names.includes(normalize(a))) &&
      !attributes.some(a => SENSITIVE_ATTR_RE.test(a)) && !isUnsafeElement(el) &&
      ["text","email","tel","date","textarea"].includes(el.type) &&
      isWritable(el);
  });
  if (matches.length !== 1 || matches[0].value || !value.trim()) return false;
  const el = matches[0];
  const probe = el.cloneNode() as typeof el;
  probe.value = value;
  if (probe.value !== value || !probe.checkValidity() || (el.maxLength >= 0 && value.length > el.maxLength)) return false;
  setNativeValue(el,value);
  return el.value === value;
}
