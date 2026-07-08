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
    const [items, total] = await Promise.all([
      prisma.organization.findMany({ where, orderBy: { createdAt: "desc" }, take: limit, skip: offset }),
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
    const org = await prisma.organization.update({ where: { id: req.params.id }, data: { status: "DISABLED" } });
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
