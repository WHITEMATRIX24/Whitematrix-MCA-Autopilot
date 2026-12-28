import { readFile } from "node:fs/promises";
import { join } from "node:path";
export async function pilot(base: string, token: string, folder: string) {
  const headers = { Authorization: "Bearer " + token };
  const call = async (path: string, body?: object) => {
    const r = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers:
        body instanceof FormData
          ? headers
          : { ...headers, "Content-Type": "application/json" },
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
    if (!r.ok)
      throw Error(path + " " + r.status + " " + (await r.text()).slice(0, 300));
    return r.json();
  };
  const name = "Synthetic Example Private Limited",
    cin = "U72900MH2020PTC000099";
  const company = (await call("/companies", { name, cin })).company;
  const root = "/companies/" + company.id;
  const master = root + "/master";
  for (const data of [
    {
      kind: "company",
      companyName: name,
      companyType: "Private Limited",
      companyEmail: "example@example.test",
      registeredOffice: "Synthetic address",
    },
    {
      kind: "auditor",
      auditorFrn: "SYN1234",
      auditorName: "Example Audit LLP",
      membershipNumber: "123456",
      signatory: "Example Partner",
      adt1Srn: "A12345678",
    },
    {
      kind: "director",
      directorName: "Sample Director",
      designation: "Director",
      din: "00000099",
    },
  ]) {
    const row = await call(master, {
      action: "propose",
      data,
      effectiveFrom: "2024-04-01",
      base: 0,
      reason: "Synthetic fixture",
    });
    await call(master, { action: "verify", id: row.id });
  }
  for (const file of [
    "reference.pdf",
    "accounts.xlsx",
    "statements.pdf",
    "auditor.docx",
    "board.docx",
  ]) {
    const form = new FormData();
    form.append("financialYear", "2025-26");
    form.append("formType", "AOC-4");
    form.append(
      "file",
      new Blob([new Uint8Array(await readFile(join(folder, file)))]),
      file,
    );
    const { jobId } = await call(root + "/documents", form);
    for (let n = 0; n < 300; n++) {
      const { job } = await call("/jobs/" + jobId);
      if (job.status === "completed") break;
      if (job.status === "failed" || n === 299)
        throw Error(file + ": " + job.errorMessage);
      await new Promise((done) => setTimeout(done, 150));
    }
  }
  const review = () =>
    call(root + "/extraction-review?formType=AOC-4&financialYear=2025-26");
  return { review, call, root };
}
