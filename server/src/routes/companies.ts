import {recheck} from "../services/checks.js";
import {companyAccess} from "../middleware/access.js";
import { Router } from "express";
import { CIN_REGEX } from "@mca-autopilot/schemas";
import { prisma } from "../db/prisma.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";
import { serverError } from "../middleware/errors.js";
import { recordAuditEvent } from "../services/auditService.js";

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

interface CompanyBody {
  name?: string;
  cin?: string;
  pan?: string | null;
  companyType?: string;
  incorporationDate?: string | null;
  financialYearEnd?: string;
  registeredAddress?: string | null;
}

function normalizeOptionalString(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function createCompaniesRouter(): Router {
  const router = Router();

  router.get(
    "/companies",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate", "reviewer"),
    async (req, res) => {
      try {
        const companies = await prisma.company.findMany({
          where: { archivedAt: null, ...(req.user!.role === "admin" ? {} : { access: { some: { userId: req.user!.sub } } }) },
          select: { id: true, name: true, cin: true, companyType: true, archivedAt: true },
          orderBy: { name: "asc" },
        });
        res.json({ companies });
      } catch (err) {
        serverError(res, err, "Failed to load companies.");
      }
    },
  );

  router.post(
    "/companies",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate"),
    async (req, res) => {
      try {
        const body = (req.body ?? {}) as CompanyBody;
        const name = typeof body.name === "string" ? body.name.trim() : "";
        const cin = typeof body.cin === "string" ? body.cin.trim().toUpperCase() : "";
        const panRaw = normalizeOptionalString(body.pan);
        const pan = panRaw ? panRaw.toUpperCase() : null;
        const companyType =
          normalizeOptionalString(body.companyType) ?? "Private Limited";
        const financialYearEnd =
          normalizeOptionalString(body.financialYearEnd) ?? "03-31";
        const registeredAddress = normalizeOptionalString(body.registeredAddress);
        const incDateRaw = normalizeOptionalString(body.incorporationDate);

        if (name.length < 2) {
          res.status(400).json({ error: "Company name must be at least 2 characters." });
          return;
        }
        if (!CIN_REGEX.test(cin)) {
          res.status(400).json({
            error:
              "Invalid CIN format. Expected 21-character MCA Corporate Identity Number (e.g. U72900MH2020PTC000001).",
          });
          return;
        }
        if (pan && !PAN_REGEX.test(pan)) {
          res.status(400).json({
            error: "Invalid PAN format. Expected 10-character PAN (e.g. AAACP0001A).",
          });
          return;
        }

        let incorporationDate: Date | null = null;
        if (incDateRaw) {
          const parsed = new Date(incDateRaw);
          if (Number.isNaN(parsed.getTime())) {
            res.status(400).json({ error: "Invalid incorporationDate format." });
            return;
          }
          incorporationDate = parsed;
        }

        const existing = await prisma.company.findUnique({ where: { cin } });
        const actor = req.user!;
        const mayRestore = existing?.archivedAt && (actor.role === "admin" ||
          await prisma.companyAccess.findUnique({ where: { companyId_userId: { companyId: existing.id, userId: actor.sub } } }));
        if (existing && !mayRestore) {
          res.status(409).json({
            error: `A company with CIN ${cin} already exists. Ask a CA or administrator to share it with you.`,
          });
          return;
        }
        if (existing) {
          const company = await prisma.$transaction(async (tx) => {
            const restored = await tx.company.update({ where: { id: existing.id }, data: { archivedAt: null, archivedById: null } });
            await recheck(tx, existing.id, "company.restored", actor.sub);
            await recordAuditEvent({
              actorUserId: actor.sub, actorEmail: actor.email, action: "company.restored",
              resourceType: "company", resourceId: existing.id, ipAddress: req.ip,
            }, tx);
            return restored;
          });
          res.status(201).json({ company });
          return;
        }

        const created = await prisma.$transaction(async (tx) => {
          const company = await tx.company.create({
            data: {
              access:{create:{userId:req.user!.sub}},
              name,
              cin,
              pan,
              companyType,
              incorporationDate,
              financialYearEnd,
              registeredAddress,
            },
          });

          await recordAuditEvent(
            {
              actorUserId: req.user?.sub ?? null,
              actorEmail: req.user?.email ?? null,
              action: "company.created",
              resourceType: "company",
              resourceId: company.id,
              ipAddress: req.ip,
              details: { name: company.name, cin: company.cin, companyType: company.companyType },
            },
            tx,
          );

          return company;
        });

        res.status(201).json({ company: created });
      } catch (err) {
        serverError(res, err, "Failed to create company.");
      }
    },
  );

  router.post(
    "/companies/:companyId/archive",
    requireAuth,
    requireRoles("admin", "ca_partner"),
    companyAccess,
    async (req, res) => {
      try {
        const companyId = String(req.params.companyId);
        const existing = await prisma.company.findUnique({ where: { id: companyId } });
        if (!existing) {
          res.status(404).json({ error: `Company ${companyId} not found.` });
          return;
        }
        if (existing.archivedAt !== null) {
          res.status(409).json({ error: `Company ${companyId} is already archived.` });
          return;
        }

        const archived = await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM companies WHERE id=${companyId}::uuid FOR UPDATE`;
          const company = await tx.company.update({
            where: { id: companyId },
            data: {
              archivedAt: new Date(),
              archivedById: req.user?.sub ?? null,
            },
          });

          await recordAuditEvent(
            {
              actorUserId: req.user?.sub ?? null,
              actorEmail: req.user?.email ?? null,
              action: "company.archived",
              resourceType: "company",
              resourceId: company.id,
              ipAddress: req.ip,
              details: { cin: company.cin, name: company.name },
            },
            tx,
          );

          await recheck(tx,companyId,"company.archived",req.user!.sub);
          return company;
        });

        res.json({ company: archived });
      } catch (err) {
        serverError(res, err, "Failed to archive company.");
      }
    },
  );

  return router;
}
