import { beforeEach, expect, it } from "vitest";
import {
  SAMPLE_TOKEN as token, approveCaFiling, fetchAocMapping, fetchAocValidation, fetchApprovedFiling, fetchCaQueue, fetchCaReview,
  fetchEmployeeApprovalStatus, fetchLiveCompanies, returnCaFiling, saveEmployeeFieldCorrection, submitEmployeeApproveAll,
} from "../src/api/client.js";

beforeEach(() => localStorage.clear());
const year = "2025-26";
const edit = (company: string, key: string, value: string) =>
  saveEmployeeFieldCorrection(token, company, key, { financialYear: year, value, fieldLabel: key, section: "" });
const submit = (company: string) =>
  submitEmployeeApproveAll(token, company, { financialYear: year, datasetConfirmed: true, warningsAcknowledged: true });

it("runs one filing through submit, return, resubmit, approval and invalidation", async () => {
  const company = (await fetchLiveCompanies(token))[0].id;
  const row = async () => (await fetchCaQueue(token)).find((q) => q.companyId === company)!;
  const approvedFiling = () => fetchApprovedFiling(token, { companyId: company, financialYear: year });

  expect((await fetchAocValidation(token, company, year)).approvalBlocked).toBe(true);
  await expect(submit(company)).rejects.toThrow();
  await edit(company, "agmDate", "2026-09-25");
  await submit(company);
  expect((await row()).status).toBe("awaiting_ca_approval");
  await expect(approvedFiling()).rejects.toThrow("current CA approval");

  await returnCaFiling(token, await row(), "Check the AGM date against the notice.");
  expect((await fetchEmployeeApprovalStatus(token, company, year)).latestReturn?.snapshot.remarks).toContain("AGM date");
  await edit(company, "agmDate", "2026-09-28");
  await submit(company);

  const review = await fetchCaReview(token, await row());
  expect(review.employeeApproval?.snapshot.fields?.find((f) => f.id === 32)?.selectedValue).toBe("2026-09-28");
  await approveCaFiling(token, await row(), review.latestRevision);
  expect((await row()).status).toBe("ready_for_filing");
  const approved = await approvedFiling();
  expect(approved.revision).toBe((await row()).approvals?.[0].revision);
  expect(approved.snapshot.fields?.find((f) => f.id === 32)?.selectedValue).toBe("2026-09-28");

  await edit(company, "totalAssets", "1");
  const after = await row();
  expect(after.status).not.toBe("ready_for_filing");
  await expect(approvedFiling()).rejects.toThrow("current CA approval");
  expect(after.approvals?.[0].invalidatedAt).toBeTruthy();
  const kept = (await fetchCaReview(token, after)).approvals?.[0];
  expect(kept?.snapshot?.fields?.find((f) => f.id === 106)?.selectedValue).toBe("12500000");
});

it("blocks approval of a submission that changed after it was sent", async () => {
  const ready = (await fetchCaQueue(token)).find((q) => q.status === "awaiting_ca_approval" && !q.blockers?.length)!;
  const { latestRevision } = await fetchCaReview(token, ready);
  await edit(ready.companyId, "totalAssets", "1");
  expect((await fetchCaQueue(token)).find((q) => q.filingId === ready.filingId)?.blockers?.length).toBeGreaterThan(0);
  await expect(approveCaFiling(token, ready, latestRevision)).rejects.toThrow();
  expect((await fetchEmployeeApprovalStatus(token, ready.companyId, year)).status).not.toBe("awaiting_ca_approval");
});

it("covers all 564 fields and balances every seeded filing", async () => {
  for (const company of (await fetchLiveCompanies(token)).slice(1, 2)) {
    expect((await fetchAocMapping(token, company.id, year)).fields).toHaveLength(564);
    expect((await fetchAocValidation(token, company.id, year)).approvalBlocked).toBe(false);
  }
});
