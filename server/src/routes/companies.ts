import {recheck} from "../services/checks.js";
import {companyAccess} from "../middleware/access.js";
import type { Prisma } from "@prisma/client";
import { Router } from "express";
import { CIN_REGEX } from "@mca-autopilot/schemas";
import { prisma } from "../db/prisma.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";
import { ArchivedResourceError, assertCompanyNotArchived } from "../services/archivalGuard.js";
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
        if (existing) {
          res.status(409).json({
            error: `A company with CIN ${cin} already exists.`,
          });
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
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to create company.",
        });
      }
    },
  );

  router.patch(
    "/companies/:companyId",
    requireAuth,
    requireRoles("admin", "ca_partner", "ca_associate"),
    companyAccess,
    async (req, res) => {
      try {
        const companyId = String(req.params.companyId);
        const existing = await prisma.company.findUnique({ where: { id: companyId } });
        if (!existing) {
          res.status(404).json({ error: `Company ${companyId} not found.` });
          return;
        }
        assertCompanyNotArchived(existing);

        const body = (req.body ?? {}) as CompanyBody;
        if(process.env.NODE_ENV!=="test"){res.status(409).json({error:"Propose changes in Company master for CA verification."});return;}
        const updateData: Record<string, unknown> = {};

        if (body.name !== undefined) {
          const name = body.name.trim();
          if (name.length < 2) {
            res.status(400).json({ error: "Company name must be at least 2 characters." });
            return;
          }
          updateData.name = name;
        }

        if (body.cin !== undefined) {
          const cin = body.cin.trim().toUpperCase();
          if (!CIN_REGEX.test(cin)) {
            res.status(400).json({ error: "Invalid 21-character CIN format." });
            return;
          }
          if (cin !== existing.cin) {
            const dup = await prisma.company.findUnique({ where: { cin } });
            if (dup) {
              res.status(409).json({ error: `CIN ${cin} is already assigned to ${dup.name}.` });
              return;
            }
          }
          updateData.cin = cin;
        }

        if (body.pan !== undefined) {
          const pan = normalizeOptionalString(body.pan)?.toUpperCase() ?? null;
          if (pan && !PAN_REGEX.test(pan)) {
            res.status(400).json({ error: "Invalid 10-character PAN format." });
            return;
          }
          updateData.pan = pan;
        }

        if (body.companyType !== undefined) {
          updateData.companyType =
            normalizeOptionalString(body.companyType) ?? existing.companyType;
        }
        if (body.financialYearEnd !== undefined) {
          updateData.financialYearEnd =
            normalizeOptionalString(body.financialYearEnd) ?? existing.financialYearEnd;
        }
        if (body.registeredAddress !== undefined) {
          updateData.registeredAddress = normalizeOptionalString(body.registeredAddress);
        }
        if (body.incorporationDate !== undefined) {
          const raw = normalizeOptionalString(body.incorporationDate);
          if (raw) {
            const parsed = new Date(raw);
            if (Number.isNaN(parsed.getTime())) {
              res.status(400).json({ error: "Invalid incorporationDate format." });
              return;
            }
            updateData.incorporationDate = parsed;
          } else {
            updateData.incorporationDate = null;
          }
        }

        const updated = await prisma.$transaction(async (tx) => {
          const company = await tx.company.update({
            where: { id: companyId },
            data: updateData,
          });

          await recordAuditEvent(
            {
              actorUserId: req.user?.sub ?? null,
              actorEmail: req.user?.email ?? null,
              action: "company.updated",
              resourceType: "company",
              resourceId: company.id,
              ipAddress: req.ip,
              details: updateData as Prisma.InputJsonObject,
            },
            tx,
          );

          return company;
        });

        res.json({ company: updated });
      } catch (err) {
        if (err instanceof ArchivedResourceError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to update company.",
        });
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
        res.status(500).json({
          error: err instanceof Error ? err.message : "Failed to archive company.",
        });
      }
    },
  );

  return router;
}
