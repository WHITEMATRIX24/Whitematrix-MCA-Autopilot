import { createHash, randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { prisma } from "../src/db/prisma.js";
import { resumeInterruptedJobs } from "../src/services/jobWorker.js";
import { LocalDocumentStorage } from "../src/services/storageService.js";

it.skipIf(process.env.MCA_TEMP_DB !== "yes")(
  "finishes uploads a restart interrupted, one file at a time",
  async () => {
    const cin = "U72900MH2020PTC000055";
    const company = await prisma.company.create({ data: { name: "Queue Private Limited", cin } });
    await prisma.financialYear.create({
      data: { companyId: company.id, label: "2025-26", start: new Date("2025-04-01"), end: new Date("2026-03-31") },
    });
    const storage = new LocalDocumentStorage();
    const ids: string[] = [];
    for (const [i, status] of ["running", "queued", "queued"].entries()) {
      const buffer = Buffer.from(`CIN,Turnover\n${cin},${i + 1}000`);
      const file = await storage.save(company.id, `${i}.csv`, buffer, "2025-26");
      const document = await prisma.document.create({
        data: {
          companyId: company.id, yearLabel: "2025-26", filename: `${i}.csv`, docType: "unclassified",
          mimeType: file.mimeType, fileType: file.fileType, storageKey: file.storageKey,
          sha256Checksum: createHash("sha256").update(buffer).digest("hex"), fileSizeBytes: BigInt(buffer.length),
        },
      });
      const job = await prisma.processingJob.create({
        data: {
          idempotencyKey: randomUUID(), companyId: company.id, documentId: document.id, jobType: "document_pipeline",
          status, payload: { formType: "AOC-4", financialYear: "2025-26" },
        },
      });
      ids.push(job.id);
    }
    await resumeInterruptedJobs({ companyId: company.id });
    const jobs = () => prisma.processingJob.findMany({ where: { id: { in: ids } }, orderBy: { startedAt: "asc" } });
    await expect.poll(async () => (await jobs()).map((j) => j.errorMessage ?? j.status), { timeout: 15000 })
      .toEqual(["completed", "completed", "completed"]);
    const done = await jobs();
    for (const [i, job] of done.slice(1).entries())
      expect(+job.startedAt!).toBeGreaterThanOrEqual(+done[i].completedAt!);
  },
  20000,
);
