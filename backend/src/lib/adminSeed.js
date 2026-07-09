/**
 * Idempotently seed the first SYSTEM_ADMIN account.
 *
 * Migrating away from env-configured admin auth: this creates a real User row
 * (reusing the existing bcrypt hash) and grants it the SYSTEM_ADMIN system
 * role. Running it repeatedly reuses the same user and role assignment, so it
 * is safe to call on every deploy.
 *
 * @param {import("@prisma/client").PrismaClient} prisma
 * @param {{ email: string, username?: string|null, passwordHash: string, displayName?: string|null }} params
 * @returns {Promise<import("@prisma/client").User>}
 */
export async function seedSystemAdmin(prisma, { email, username, passwordHash, displayName } = {}) {
  if (!email) throw new Error("A system admin email is required");
  if (!passwordHash) throw new Error("A system admin passwordHash is required");

  const resolvedDisplayName = displayName || username || email;

  const user = await prisma.user.upsert({
    where: { email },
    update: {
      username: username ?? null,
      passwordHash,
      displayName: resolvedDisplayName,
      status: "ACTIVE",
    },
    create: {
      email,
      username: username ?? null,
      passwordHash,
      displayName: resolvedDisplayName,
      status: "ACTIVE",
    },
  });

  await prisma.systemRoleAssignment.upsert({
    where: { userId_role: { userId: user.id, role: "SYSTEM_ADMIN" } },
    update: {},
    create: { userId: user.id, role: "SYSTEM_ADMIN" },
  });

  return user;
}

/**
 * Read the system-admin seed configuration from the environment. Email falls
 * back to `<username>@showroom.local` when `ADMIN_EMAIL` is not set, since the
 * legacy env admin only carried a username. Returns nulls when unset so the
 * caller can decide whether seeding is possible.
 */
export function readSystemAdminSeedFromEnv(env = process.env) {
  const username = env.ADMIN_USERNAME || null;
  const passwordHash = env.ADMIN_PASSWORD_HASH || null;
  const email = env.ADMIN_EMAIL || (username ? `${username}@showroom.local` : null);
  return { email, username, passwordHash, displayName: username };
}
