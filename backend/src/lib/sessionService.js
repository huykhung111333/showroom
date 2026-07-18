import prisma from "./prisma.js";
import { hashSessionToken } from "./sessionToken.js";
import { derivePermissions } from "./permissions.js";

export const SESSION_COOKIE_NAME =
  process.env.SESSION_COOKIE_NAME || "showroom_session";

/**
 * Resolve a raw session token into an actor, or null if the session is
 * missing/expired/revoked or the user is disabled. Looks the session up by its
 * stored hash (never the raw token), loads the user's system roles and single
 * active org membership, and derives the flat permission set.
 *
 * Best-effort touches `lastUsedAt` for session activity tracking.
 *
 * @param {string} token
 * @param {import("@prisma/client").PrismaClient} [client]
 */
export async function resolveSessionActor(token, client = prisma) {
  if (!token) return null;

  const session = await client.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: {
      user: {
        include: {
          systemRoles: true,
          memberships: {
            // A membership only grants access while BOTH the membership and its
            // organization are ACTIVE. Disabling an org therefore strips its
            // org-derived permissions from any still-live session immediately;
            // a user who also holds a system role keeps that system access.
            where: { status: "ACTIVE", organization: { status: "ACTIVE" } },
            include: { organization: true },
          },
        },
      },
    },
  });

  if (!session || session.revokedAt) return null;
  if (session.expiresAt.getTime() <= Date.now()) return null;

  const user = session.user;
  if (!user || user.status === "DISABLED") return null;

  const membership = user.memberships[0] ?? null;
  const systemRoles = user.systemRoles.map((assignment) => assignment.role);
  const organizationRole = membership?.role ?? null;

  // Fire-and-forget activity touch; never block auth on it.
  void client.session
    .update({ where: { id: session.id }, data: { lastUsedAt: new Date() } })
    .catch(() => {});

  return {
    userId: user.id,
    email: user.email,
    accountType: user.accountType,
    status: user.status,
    systemRoles,
    organizationId: membership?.organizationId ?? null,
    organizationRole,
    permissions: derivePermissions(systemRoles, organizationRole, membership?.organization?.publishPolicy),
    sessionId: session.id,
  };
}
