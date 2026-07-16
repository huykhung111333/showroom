import express from "express";
import bcrypt from "bcryptjs";
import prisma from "../lib/prisma.js";
import { parsePagination } from "../lib/pagination.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { hasPermission } from "../lib/authz.js";
import { PERMISSIONS } from "../lib/permissions.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import { userCreateSchema, userUpdateSchema } from "../validation/userSchemas.js";
import { assertSingleStaffRole, assertStaffRoleUpdate } from "../lib/accountService.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);
// User management requires either the system-wide or the org-scoped capability.
router.use((req, res, next) => {
  if (
    hasPermission(req.actor, PERMISSIONS.SYSTEM_USERS_MANAGE) ||
    hasPermission(req.actor, PERMISSIONS.ORG_USERS_MANAGE)
  ) {
    return next();
  }
  return next(new ApiError(403, "Insufficient permissions"));
});

const userInclude = { systemRoles: true, memberships: { include: { organization: true } } };

function isSystemManager(actor) {
  return hasPermission(actor, PERMISSIONS.SYSTEM_USERS_MANAGE);
}

function serializeUser(user) {
  const membership = user.memberships?.[0] ?? null;
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    status: user.status,
    systemRoles: user.systemRoles.map((assignment) => assignment.role),
    organization: membership
      ? { id: membership.organization.id, name: membership.organization.name, slug: membership.organization.slug }
      : null,
    organizationRole: membership?.role ?? null,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

async function loadUser(id) {
  const user = await prisma.user.findUnique({ where: { id }, include: userInclude });
  if (!user) throw new ApiError(404, "User not found");
  return user;
}

// Org managers may only act on non-system users who belong to their own organization.
function assertCanManage(actor, user) {
  if (isSystemManager(actor)) return;
  const inOrg = user.memberships?.some((m) => m.organizationId === actor.organizationId);
  if (!inOrg) throw new ApiError(404, "User not found");
  if (user.systemRoles?.length > 0) {
    throw new ApiError(403, "Organization managers cannot manage system-role users");
  }
}

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePagination(req.query);
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const where = {
      ...(req.query.status ? { status: req.query.status } : {}),
      ...(q
        ? { OR: [{ email: { contains: q, mode: "insensitive" } }, { displayName: { contains: q, mode: "insensitive" } }] }
        : {}),
    };
    if (isSystemManager(req.actor)) {
      if (req.query.organizationId) {
        where.memberships = { some: { organizationId: req.query.organizationId } };
      }
    } else {
      where.memberships = { some: { organizationId: req.actor.organizationId } };
    }

    // Sort from an allowlist only — never interpolate arbitrary columns.
    // organizationRole/organization name aren't sortable here: they live on the
    // related membership/organization row, not a plain column on User.
    const SORT_FIELDS = new Set(["email", "displayName", "status", "createdAt"]);
    const sortField = SORT_FIELDS.has(String(req.query.sort)) ? String(req.query.sort) : "createdAt";
    const sortOrder = req.query.order === "asc" ? "asc" : "desc";
    // A single-column sort ties on repeated values (e.g. many users sharing a
    // status), which reshuffles rows across offset pages. Break ties on the
    // unique id so pagination stays stable regardless of sortField.
    const orderBy = [{ [sortField]: sortOrder }, { id: "asc" }];
    const [items, total] = await Promise.all([
      prisma.user.findMany({ where, include: userInclude, orderBy, take: limit, skip: offset }),
      prisma.user.count({ where }),
    ]);
    res.json({ data: items.map(serializeUser), total, limit, offset });
  }),
);

router.post(
  "/",
  validateBody(userCreateSchema),
  asyncHandler(async (req, res) => {
    const body = req.validatedBody;
    const email = body.email.trim().toLowerCase();
    const systemRoles = body.systemRoles ?? [];
    const organizationId = body.organizationId ?? null;
    const organizationRole = body.organizationRole ?? null;

    if (!isSystemManager(req.actor)) {
      if (systemRoles.length > 0) throw new ApiError(403, "You cannot assign system roles");
      if (organizationId !== req.actor.organizationId) {
        throw new ApiError(403, "You can only create users in your own organization");
      }
      if (!organizationRole) throw new ApiError(400, "organizationRole is required");
    }

    assertSingleStaffRole({ systemRoles, organizationId, organizationRole });

    if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
      throw new ApiError(409, "A user with this email already exists");
    }

    if (organizationId) {
      const org = await prisma.organization.findUnique({ where: { id: organizationId } });
      if (!org) throw new ApiError(404, "Organization not found");
      if (org.status === "DISABLED") throw new ApiError(409, "Cannot add users to a disabled organization");
      if (!organizationRole) throw new ApiError(400, "organizationRole is required when organizationId is set");
    }

    const passwordHash = bcrypt.hashSync(body.temporaryPassword, 10);
    const user = await prisma.$transaction(async (tx) => {
      // Every user here is created with a temporaryPassword, so they must
      // change it before using anything else (see middleware/auth.js).
      const created = await tx.user.create({
        data: { email, displayName: body.displayName, passwordHash, status: "PENDING_PASSWORD_CHANGE" },
      });
      for (const role of systemRoles) {
        await tx.systemRoleAssignment.create({ data: { userId: created.id, role } });
      }
      if (organizationId) {
        await tx.organizationMembership.create({
          data: { userId: created.id, organizationId, role: organizationRole },
        });
      }
      return tx.user.findUnique({ where: { id: created.id }, include: userInclude });
    });

    res.status(201).json(serializeUser(user));
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = await loadUser(req.params.id);
    assertCanManage(req.actor, user);
    res.json(serializeUser(user));
  }),
);

router.patch(
  "/:id",
  validateBody(userUpdateSchema),
  asyncHandler(async (req, res) => {
    const user = await loadUser(req.params.id);
    assertCanManage(req.actor, user);
    const { displayName, organizationRole, systemRoles } = req.validatedBody;

    if (systemRoles !== undefined && !isSystemManager(req.actor)) {
      throw new ApiError(403, "You cannot assign system roles");
    }
    assertStaffRoleUpdate(user, { systemRoles, organizationRole });

    await prisma.$transaction(async (tx) => {
      if (displayName !== undefined) {
        await tx.user.update({ where: { id: user.id }, data: { displayName } });
      }
      if (organizationRole !== undefined) {
        const membership = isSystemManager(req.actor)
          ? user.memberships?.[0]
          : user.memberships?.find((item) => item.organizationId === req.actor.organizationId);
        if (!membership) throw new ApiError(409, "User has no organization membership to update");
        await tx.organizationMembership.update({ where: { id: membership.id }, data: { role: organizationRole } });
      }
      if (systemRoles !== undefined) {
        await tx.systemRoleAssignment.deleteMany({ where: { userId: user.id } });
        for (const role of systemRoles) {
          await tx.systemRoleAssignment.create({ data: { userId: user.id, role } });
        }
      }
    });

    res.json(serializeUser(await loadUser(user.id)));
  }),
);

async function setStatus(req, res, status) {
  const user = await loadUser(req.params.id);
  assertCanManage(req.actor, user);
  const updated = await prisma.user.update({ where: { id: user.id }, data: { status }, include: userInclude });
  res.json(serializeUser(updated));
}

router.post("/:id/disable", asyncHandler((req, res) => setStatus(req, res, "DISABLED")));
router.post("/:id/enable", asyncHandler((req, res) => setStatus(req, res, "ACTIVE")));

router.post(
  "/:id/logout-all",
  asyncHandler(async (req, res) => {
    const user = await loadUser(req.params.id);
    assertCanManage(req.actor, user);
    await prisma.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    res.json({ success: true });
  }),
);

export default router;
