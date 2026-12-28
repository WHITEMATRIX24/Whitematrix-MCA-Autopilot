import { it, expect } from "vitest";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { pilot } from "../scripts/pilot.js";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import { signJwt } from "../src/middleware/auth.js";
it.skipIf(process.env.MCA_TEMP_DB !== "yes")(
  "prepares a synthetic five-document AOC-4",
  async () => {
    const folder = process.env.LOCAL_STORAGE_PATH + "-fixtures";
    execFileSync("../backend/.venv/bin/python", [
      "../backend/app/pipeline/sample.py",
      folder,
    ]);
    const app = createApp().listen(0, "127.0.0.1");
    try {
      await once(app, "listening");
      const user = await prisma.user.create({
        data: {
          email: "pilot@example.test",
          fullName: "Synthetic CA",
          role: "ca_partner",
          hashedPassword: "unused",
        },
      });
      const token = signJwt({
        sub: user.id,
        email: user.email,
        role: user.role,
      });
      const { review, call, root } = await pilot(
        "http://127.0.0.1:" +
          (app.address() as { port: number }).port +
          "/api/v1",
        token,
        folder,
      );
      const { filing, candidates, fields } = await review();
      const refs = candidates.map((c: any) => [
        c.fieldKey,
        c.extractedValue,
        c.sourceReference.location,
      ]);
      expect(refs).toContainEqual(["totalAssets", "12500000", "BS!C3"]);
      expect(refs).toContainEqual(["boardMeetingCount", "2", "Paragraph 2"]);
      expect(
        refs.some(
          (r: string[]) =>
            r[0] === "turnover" &&
            r[1] === "8500000" &&
            r[2]?.includes("tesseract_ocr"),
        ),
      ).toBe(true);
      expect(new Set(candidates.map((c: any) => c.documentId)).size).toBe(5);
      expect(
        fields.filter((f: any) => f.validationStatus === "conflict"),
      ).toEqual([]);
      const path = "/filings/" + filing.id;
      const state = async () => await call(path + "/checks");
      const approve = (revision: number) =>
        call(path + "/checks", { revision, confirm: true });
      const edit = (value: string) =>
        call(path + "/fields/totalAssets/review", {
          action: "correct",
          correctedValue: value,
        });
      const before = (await state()).current;
      expect(before.automated).toEqual([]);
      expect(before.pending.length).toBeGreaterThan(10);
      expect(before.snapshot.values.membershipNumber).toBe("123456");
      await expect(approve(before.revision)).rejects.toThrow("409");
      for (const field of fields.filter((f: any) => f.selectedCandidateId)) {
        await call(path + "/fields/" + field.fieldKey + "/review", {
          action: "approve",
          candidateId: field.selectedCandidateId,
        });
      }
      const ready = (await state()).current;
      expect(ready.pending).toEqual([]);
      await expect(approve(before.revision)).rejects.toThrow("409");
      const approved = await approve(ready.revision);
      expect((await review()).filing.status).toBe("approved");
      await edit("12500000.01");
      const invalid = await state();
      expect(invalid.current.automated).toContain(
        "Assets must equal equity plus liabilities",
      );
      expect(invalid.approvals[0]).toEqual(approved);
      expect((await review()).filing.status).toBe("in_review");
      await expect(approve(invalid.current.revision)).rejects.toThrow("409");
      await edit("12500000");
      const fixed = (await state()).current;
      expect(fixed.automated).toEqual([]);
      await approve(fixed.revision);
      expect((await state()).approvals).toHaveLength(2);
      const director = (await call(root + "/master")).master.find(
        (m: any) => m.kind === "director",
      );
      const revision = await call(root + "/master", {
        action: "propose",
        base: 1,
        data: { ...director.data, designation: "Managing Director" },
        reason: "Change",
        effectiveFrom: "2024-04-01",
      });
      await call(root + "/master", { action: "verify", id: revision.id });
      expect((await review()).filing.status).toBe("in_review");
      expect(
        await prisma.auditLog.count({
          where: { resourceId: filing.id, action: "approval.invalidated" },
        }),
      ).toBe(2);
      await expect(
        prisma.filingCheck.update({
          where: { id: approved.id },
          data: { trigger: "edited" },
        }),
      ).rejects.toThrow();
    } finally {
      app.close();
    }
  },
  90000,
);
