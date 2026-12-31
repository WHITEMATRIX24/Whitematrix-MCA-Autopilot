export interface ApprovedAoc4 {
  filingId: string;
  revision: number;
  datasetHash: string;
  cin: string;
  companyName?: string;
  year: string;
  sample: boolean;
  fields: { id: number; value: string; label?: string }[];
}

export async function fetchApprovedAoc4(base: string, token: string, companyId: string, year: string): Promise<ApprovedAoc4> {
  const url = new URL(base);
  const local = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if ((!local && url.protocol !== "https:") || url.username || url.password || url.search || url.hash ||
      url.pathname.replace(/\/$/, "") !== "/api/v1" || !/^\d{4}-\d{2}$/.test(year)) {
    throw new Error("Use the workspace API ending in /api/v1 and a valid financial year. Use HTTPS outside localhost.");
  }
  url.pathname = "/api/v1/companies/" + encodeURIComponent(companyId) + "/approved-filing-snapshot";
  url.searchParams.set("financialYear", year);
  const response = await fetch(url, {
    headers: { Authorization: "Bearer " + token }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12000),
  });
  return parseApprovedAoc4(response.status, await response.json().catch(() => null), companyId, year);
}

export function parseApprovedAoc4(httpStatus: number, data: any, companyId: string, year: string): ApprovedAoc4 {
  if (httpStatus === 409) throw new Error("This filing needs a current CA approval.");
  if (httpStatus !== 200 || !data) throw new Error("Could not load approved AOC-4 data (" + httpStatus + ").");
  const { filingId, revision, status, snapshot } = data;
  if (status !== "ready_for_filing" || typeof filingId !== "string" || !Number.isSafeInteger(revision) || revision < 1 ||
      snapshot?.companyId !== companyId || snapshot?.financialYear !== year || snapshot?.formType !== "AOC-4" ||
      snapshot?.formVersion !== "v3-2025.07" || !/^[a-f0-9]{64}$/.test(snapshot.datasetHash ?? "") ||
      !/^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/.test(snapshot.companyCin ?? "") || !Array.isArray(snapshot.fields)) {
    throw new Error("The CA approval does not match this company, year or supported AOC-4 version.");
  }
  const fields = snapshot.fields.flatMap((field: { id: number; label?: unknown; selectedValue: unknown; status: string }) =>
    Number.isSafeInteger(field.id) && typeof field.selectedValue === "string" && field.selectedValue.trim() &&
    ["extracted", "company_master", "calculated", "approved", "awaiting_review"].includes(field.status)
      ? [{ id: field.id, value: field.selectedValue.trim(), label: typeof field.label === "string" ? field.label : undefined }] : [],
  ) as ApprovedAoc4["fields"];
  if (new Set(fields.map(({ id }) => id)).size !== fields.length) throw new Error("Duplicate approved field IDs.");
  const sample = /\b(sample|synthetic|placeholder)\b/i.test(snapshot.companyName ?? "");
  return { filingId, revision, datasetHash: snapshot.datasetHash, cin: snapshot.companyCin,
    companyName: typeof snapshot.companyName === "string" ? snapshot.companyName.trim() : undefined, year, sample, fields };
}
