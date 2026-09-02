import bcrypt from "bcryptjs";
import prisma from "./prisma.js";
import { generateSessionToken } from "./sessionToken.js";
import { derivePermissions } from "./permissions.js";
import { ApiError } from "../middleware/errors.js";

export const LOCKOUT_THRESHOLD = 5;
export const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
export const IP_FAILURE_THRESHOLD = 20;

// A well-formed bcrypt hash of a random value, used to equalize timing when no
// user is found so login timing does not reveal whether an account exists.
const DUMMY_HASH = bcrypt.hashSync("timing-equalizer-placeholder", 10);

export function normalizeLoginIdentifier(identifier) {
  return String(identifier ?? "").trim().toLowerCase();
}

const userInclude = {
  systemRoles: true,
  memberships: {
    where: { status: "ACTIVE", organization: { status: "ACTIVE" } },
    include: { organization: true },
  },
};

export async function findUserForLogin(identifier, client = prisma) {
  const value = normalizeLoginIdentifier(identifier);
  if (!value) return null;
  const user = await client.user.findFirst({
    where: { OR: [{ email: value }, { username: value }] },
    include: userInclude,
  });
  if (!user || user.systemRoles.length > 0 || user.memberships.length > 0) return user;

  // A member-only account must not mint a new session after its last active
  // organization was disabled. System users and users with another active org
  // membership are allowed through by the checks above.
  const disabledOrganizationMembership = await client.organizationMembership.findFirst({
    where: { userId: user.id, status: "ACTIVE", organization: { status: "DISABLED" } },
    select: { id: true },
  });
  return disabledOrganizationMembership ? null : user;
}

/** Verify a password, always doing bcrypt work to equalize timing. */
export async function verifyPassword(password, user) {
  const hash = user?.passwordHash ?? DUMMY_HASH;
  const ok = await bcrypt.compare(password, hash);
  return Boolean(user) && ok;
}

export function isLockedOut(user) {
  return Boolean(user?.lockedUntil && user.lockedUntil.getTime() > Date.now());
}

export async function registerFailedLogin(user, client = prisma) {
  const nextCount = (user.failedLoginCount ?? 0) + 1;
  const data = { failedLoginCount: nextCount };
  if (nextCount >= LOCKOUT_THRESHOLD) {
    data.lockedUntil = new Date(Date.now() + LOCKOUT_DURATION_MS);
    data.failedLoginCount = 0; // reset the counter once locked
  }
  await client.user.update({ where: { id: user.id }, data });
}

export async function registerSuccessfulLogin(user, client = prisma) {
  await client.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
}

export async function countRecentIpFailures(ipAddress, client = prisma) {
  if (!ipAddress) return 0;
  return client.loginAttempt.count({
    where: {
      ipAddress,
      success: false,
      createdAt: { gte: new Date(Date.now() - LOCKOUT_WINDOW_MS) },
    },
  });
}

export async function recordLoginAttempt(attempt, client = prisma) {
  await client.loginAttempt.create({
    data: {
      userId: attempt.userId ?? null,
      emailOrUsername: String(attempt.emailOrUsername ?? "").slice(0, 300),
      organizationId: attempt.organizationId ?? null,
      ipAddress: attempt.ipAddress ?? null,
      userAgent: attempt.userAgent ?? null,
      success: Boolean(attempt.success),
      failureReason: attempt.failureReason ?? null,
    },
  });
}

export async function createSession(userId, { maxAgeMs, ipAddress, userAgent }, client = prisma) {
  const { token, tokenHash } = generateSessionToken();
  const session = await client.session.create({
    data: {
      userId,
      tokenHash,
      expiresAt: new Date(Date.now() + maxAgeMs),
      ipAddress: ipAddress ?? null,
      userAgent: userAgent ?? null,
    },
  });
  return { token, session };
}

// Google callbacks resolve an external identity before this step. Serialize the
// final session creation with account closure so a closure either revokes this
// session or blocks it from being created after the CUSTOMER is disabled.
export async function createSessionForActiveCustomer(userId, options, client = prisma) {
  return client.$transaction(async (tx) => {
    const active = await tx.user.updateMany({
      where: { id: userId, accountType: "CUSTOMER", status: "ACTIVE" },
      data: { lastLoginAt: new Date() },
    });
    if (active.count !== 1) throw new ApiError(401, "Google sign-in could not be completed.");
    return createSession(userId, options, tx);
  });
}

/**
 * The `/me` source-of-truth payload: user, system roles, single org, org role,
 * and derived permissions. Returns null if the user no longer exists.
 */
export async function buildMePayload(userId, client = prisma) {
  const user = await client.user.findUnique({
    where: { id: userId },
    include: userInclude,
  });
  if (!user) return null;

  const membership = user.memberships[0] ?? null;
  const systemRoles = user.systemRoles.map((assignment) => assignment.role);
  const organizationRole = membership?.role ?? null;

  return {
    user: {
      id: user.id,
      email: user.email,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      accountType: user.accountType,
      status: user.status,
    },
    systemRoles,
    organization: membership
      ? {
          id: membership.organization.id,
          name: membership.organization.name,
          slug: membership.organization.slug,
        }
      : null,
    organizationRole,
    permissions: derivePermissions(systemRoles, organizationRole, membership?.organization?.publishPolicy),
  };
}
