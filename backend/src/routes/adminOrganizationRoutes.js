import express from "express";
import prisma from "../lib/prisma.js";
import { parsePagination } from "../lib/pagination.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { requirePermission } from "../middleware/authz.js";
import { PERMISSIONS } from "../lib/permissions.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import {
  organizationCreateSchema,
  organizationUpdateSchema,
} from "../validation/organizationSchemas.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);
// Managing organizations is a system-admin-only capability.
router.use(requirePermission(PERMISSIONS.SYSTEM_ORGANIZATIONS_MANAGE));

function serializeOrganization(org) {
  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    status: org.status,
    publishPolicy: org.publishPolicy,
    createdAt: org.createdAt,
    updatedAt: org.updatedAt,
  };
}

function slugify(value) {
  return String(value ?? "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function uniqueSlug(input) {
  const base = slugify(input) || `org-${Date.now()}`;
  let slug = base;
  let i = 2;
  while (await prisma.organization.findUnique({ where: { slug }, select: { id: true } })) {
    slug = `${base}-${i++}`;
  }
  return slug;
}

async function requireOrganization(id) {
  const org = await prisma.organization.findUnique({ where: { id } });
  if (!org) throw new ApiError(404, "Organization not found");
  return org;
}

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePagination(req.query);
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const where = {
      ...(req.query.status ? { status: req.query.status } : {}),
      ...(q
        ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { slug: { contains: q, mode: "insensitive" } }] }
        : {}),
    };
    // Sort from an allowlist only — never interpolate arbitrary columns.
    const SORT_FIELDS = new Set(["name", "slug", "status", "createdAt"]);
    const sortField = SORT_FIELDS.has(String(req.query.sort)) ? String(req.query.sort) : "createdAt";
    const sortOrder = req.query.order === "asc" ? "asc" : "desc";
    // A single-column sort ties on repeated values (e.g. many orgs sharing a
    // status), which reshuffles rows across offset pages. Break ties on the
    // unique id so pagination stays stable regardless of sortField.
    const orderBy = [{ [sortField]: sortOrder }, { id: "asc" }];
    const [items, total] = await Promise.all([
      prisma.organization.findMany({ where, orderBy, take: limit, skip: offset }),
      prisma.organization.count({ where }),
    ]);
    res.json({ data: items.map(serializeOrganization), total, limit, offset });
  }),
);

router.post(
  "/",
  validateBody(organizationCreateSchema),
  asyncHandler(async (req, res) => {
    const { name, slug, publishPolicy } = req.validatedBody;
    if (slug && (await prisma.organization.findUnique({ where: { slug }, select: { id: true } }))) {
      throw new ApiError(409, "An organization with this slug already exists");
    }
    const org = await prisma.organization.create({
      data: {
        name,
        slug: slug ?? (await uniqueSlug(name)),
        ...(publishPolicy ? { publishPolicy } : {}),
        createdByUserId: req.actor?.userId ?? null,
      },
    });
    res.status(201).json(serializeOrganization(org));
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    res.json(serializeOrganization(await requireOrganization(req.params.id)));
  }),
);

router.patch(
  "/:id",
  validateBody(organizationUpdateSchema),
  asyncHandler(async (req, res) => {
    await requireOrganization(req.params.id);
    const { name, slug, publishPolicy } = req.validatedBody;
    if (slug) {
      const clash = await prisma.organization.findUnique({ where: { slug }, select: { id: true } });
      if (clash && clash.id !== req.params.id) {
        throw new ApiError(409, "An organization with this slug already exists");
      }
    }
    const org = await prisma.organization.update({
      where: { id: req.params.id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(slug !== undefined ? { slug } : {}),
        ...(publishPolicy !== undefined ? { publishPolicy } : {}),
      },
    });
    res.json(serializeOrganization(org));
  }),
);

router.post(
  "/:id/disable",
  asyncHandler(async (req, res) => {
    await requireOrganization(req.params.id);
    const { org, revokedSessionCount } = await prisma.$transaction(async (tx) => {
      const updated = await tx.organization.update({
        where: { id: req.params.id },
        data: { status: "DISABLED" },
      });

      // Revoke live sessions of members whose ONLY access came from this org.
      // A member who also holds a system role keeps their session; resolveSessionActor
      // drops the disabled org's membership so only their system permissions remain.
      const memberships = await tx.organizationMembership.findMany({
        where: { organizationId: req.params.id, status: "ACTIVE" },
        select: { userId: true },
      });
      const memberIds = memberships.map((m) => m.userId);
      if (memberIds.length === 0) return { org: updated, revokedSessionCount: 0 };

      const systemRoleHolders = await tx.systemRoleAssignment.findMany({
        where: { userId: { in: memberIds } },
        select: { userId: true },
      });
      const systemUserIds = new Set(systemRoleHolders.map((r) => r.userId));
      const orgOnlyUserIds = memberIds.filter((id) => !systemUserIds.has(id));
      if (orgOnlyUserIds.length === 0) return { org: updated, revokedSessionCount: 0 };

      const { count } = await tx.session.updateMany({
        where: { userId: { in: orgOnlyUserIds }, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return { org: updated, revokedSessionCount: count };
    });

    // Surfaced to the audit middleware descriptor (no tokens/secrets logged).
    res.locals.revokedSessionCount = revokedSessionCount;
    res.json(serializeOrganization(org));
  }),
);

router.post(
  "/:id/enable",
  asyncHandler(async (req, res) => {
    await requireOrganization(req.params.id);
    const org = await prisma.organization.update({ where: { id: req.params.id }, data: { status: "ACTIVE" } });
    res.json(serializeOrganization(org));
  }),
);

export default router;
