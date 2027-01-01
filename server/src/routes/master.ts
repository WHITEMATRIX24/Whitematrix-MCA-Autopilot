import { recheck } from "../services/checks.js";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";
import { companyAccess } from "../middleware/access.js";
import { recordAuditEvent } from "../services/auditService.js";
import { financialYearRow } from "../services/financialYear.js";
import { isFinancialYear } from "@mca-autopilot/schemas";

const text = z.string().trim().min(1).max(500);
const date = z.string().date();
const details = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("company"),
    companyName: text,
    companyEmail: z.string().email(),
    registeredOffice: text,
    pan: z
      .string()
      .regex(/^[A-Z]{5}\d{4}[A-Z]$/)
      .optional(),
    companyType: text,
    incorporationDate: date.optional(),
  }),
  z.object({
    kind: z.literal("director"),
    din: z.string().regex(/^\d{8}$/),
    directorName: text,
    designation: text,
  }),
  z.object({
    kind: z.literal("auditor"),
    auditorFrn: z.string().regex(/^[A-Z0-9-]{3,20}$/),
    auditorName: text,
    membershipNumber: z.string().regex(/^\d{5,8}$/),
    adt1Srn: z.string().regex(/^[A-Z0-9]{8,20}$/),
    signatory: text,
  }),
]);
const action = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("propose"),
    data: details,
    effectiveFrom: date,
    effectiveTo: date.optional(),
    reason: text,
    documentId: z.string().uuid().optional(),
    location: text.optional(),
    base: z.number().int().nonnegative(),
  }),
  z.object({ action: z.enum(["verify", "reject"]), id: z.string().uuid() }),
  z.object({
    action: z.literal("year"),
    label: z
      .string()
      .refine(isFinancialYear)
      .refine((s) => Number(s.slice(0, 4)) >= 1900),
  }),
  z.object({ action: z.enum(["grant", "revoke"]), email: z.string().email() }),
]);

class Refused extends Error {}

export function masterRouter() {
  const router = Router();
  const path = "/companies/:companyId/master";
  router.get(path, requireAuth, companyAccess, async (req, res) => {
    try {
      const company = await prisma.company.findFirst({
        where: { id: String(req.params.companyId), archivedAt: null },
        include: {
          years: { orderBy: { label: "desc" } },
          master: {
            orderBy: { proposedAt: "desc" },
            include: {
              verifier: { select: { fullName: true } },
              proposer: { select: { fullName: true } },
            },
          },
          access:
            req.user!.role === "admin" || req.user!.role === "ca_partner"
              ? { select: { user: { select: { email: true, role: true } } } }
              : false,
        },
      });
      if (!company) {
        res.sendStatus(404);
        return;
      }
      res.json(company);
    } catch {
      res.sendStatus(400);
    }
  });
  router.post(
    path,
    requireAuth,
    requireRoles("ca_partner", "ca_associate", "admin"),
    companyAccess,
    async (req, res) => {
      const parsed = action.safeParse(req.body);
      if (!parsed.success) {
        res
          .status(400)
          .json({
            error: parsed.error.issues
              .map((i) => i.path.join(".") + " " + i.message)
              .join(", "),
          });
        return;
      }
      const input = parsed.data,
        companyId = String(req.params.companyId),
        actor = req.user!;
      const managing = input.action === "grant" || input.action === "revoke";
      if (
        (managing && actor.role === "ca_associate") ||
        (!managing && actor.role === "admin" && input.action !== "year") ||
        (["verify", "reject"].includes(input.action) &&
          actor.role !== "ca_partner")
      ) {
        res.sendStatus(403);
        return;
      }
      try {
        const result = await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM companies WHERE id=${companyId}::uuid FOR UPDATE`;
          const company = await tx.company.findFirstOrThrow({
            where: { id: companyId, archivedAt: null },
          });
          let resourceId = companyId;
          if (input.action === "year") {
            await tx.financialYear.create({ data: financialYearRow(companyId, input.label) });
          } else if ("email" in input) {
            const staff = await tx.user.findFirst({
              where: {
                email: input.email.toLowerCase(),
                isActive: true,
                role: { not: "admin" },
              },
            });
            if (!staff) throw new Refused("No active account uses that email. Create the account first.");
            if (staff.id === actor.sub) throw new Refused("You can't change your own access.");
            resourceId = staff.id;
            const access = { companyId, userId: staff.id };
            const has = await tx.companyAccess.findUnique({ where: { companyId_userId: access } });
            if (!has === (input.action === "revoke"))
              throw new Refused(has ? "That person already has access." : "That person has no access to remove.");
            if (input.action === "grant")
              await tx.companyAccess.create({ data: access });
            else
              await tx.companyAccess.delete({
                where: { companyId_userId: access },
              });
          } else if (input.action === "propose") {
            const {
              data,
              effectiveFrom,
              effectiveTo,
              documentId,
              location,
              reason,
            } = input;
            if (effectiveTo && effectiveTo < effectiveFrom) throw Error();
            if (documentId)
              await tx.document.findFirstOrThrow({
                where: {
                  id: documentId,
                  companyId,
                  archivedAt: null,
                  scanStatus: "clean",
                },
              });
            const kind = data.kind;
            const identifier =
              kind === "company"
                ? company.cin
                : kind === "director"
                  ? data.din
                  : data.auditorFrn;
            const recordKey =
              kind === "company"
                ? "company"
                : kind + ":" + identifier + ":" + effectiveFrom;
            const last = await tx.masterVersion.findFirst({
              where: { companyId, recordKey },
              orderBy: { version: "desc" },
            });
            if (
              (last?.version ?? 0) !== input.base ||
              last?.status === "pending"
            )
              throw Error();
            const key = { kind, identifier };
            if (kind !== "company")
              await tx.party.createMany({ data: [key], skipDuplicates: true });
            const partyId =
              kind === "company"
                ? null
                : (
                    await tx.party.findUniqueOrThrow({
                      where: { kind_identifier: key },
                    })
                  ).id;
            const row = await tx.masterVersion.create({
              data: {
                companyId,
                kind,
                recordKey,
                partyId,
                version: input.base + 1,
                effectiveFrom: new Date(effectiveFrom),
                effectiveTo: effectiveTo ? new Date(effectiveTo) : null,
                proposedBy: actor.sub,
                documentId,
                location,
                reason,
                data: {
                  ...data,
                  ...(kind === "company" ? { cin: company.cin } : {}),
                },
              },
            });
            resourceId = row.id;
          } else {
            const row = await tx.masterVersion.findFirstOrThrow({
              where: { id: input.id, companyId, status: "pending" },
            });
            if (input.action === "verify") {
              if (row.documentId)
                await tx.document.findFirstOrThrow({
                  where: {
                    companyId,
                    id: row.documentId,
                    archivedAt: null,
                    scanStatus: "clean",
                  },
                });
              await tx.masterVersion.updateMany({
                where: {
                  companyId,
                  recordKey: row.recordKey,
                  status: "verified",
                },
                data: { status: "superseded" },
              });
              if (
                row.partyId &&
                (await tx.masterVersion.findFirst({
                  where: {
                    companyId,
                    partyId: row.partyId,
                    status: "verified",
                    ...(row.effectiveTo
                      ? { effectiveFrom: { lte: row.effectiveTo } }
                      : {}),
                    OR: [
                      { effectiveTo: null },
                      { effectiveTo: { gte: row.effectiveFrom } },
                    ],
                  },
                }))
              )
                throw Error();
              if (row.kind === "company") {
                const d = row.data as Record<string, string>;
                await tx.company.update({
                  where: { id: companyId },
                  data: {
                    name: d.companyName,
                    registeredAddress: d.registeredOffice,
                    companyType: d.companyType,
                    pan: d.pan,
                    incorporationDate: d.incorporationDate
                      ? new Date(d.incorporationDate)
                      : undefined,
                  },
                });
              }
            }
            await tx.masterVersion.update({
              where: { id: row.id },
              data: {
                status: input.action === "verify" ? "verified" : "rejected",
                verifiedBy: actor.sub,
                verifiedAt: new Date(),
              },
            });
            resourceId = row.id;
          }
          if (input.action === "verify")
            await recheck(tx, companyId, "master.verify", actor.sub);
          await recordAuditEvent(
            {
              actorUserId: actor.sub,
              action: "master." + input.action,
              resourceType: "master",
              resourceId,
              details: { companyId },
            },
            tx,
          );
          return { id: resourceId };
        });
        res.json(result);
      } catch (err) {
        res.status(409).json({
          error: err instanceof Refused ? err.message : "Check dates, duplicate records, source and access. Reload before retrying.",
        });
      }
    },
  );
  return router;
}
