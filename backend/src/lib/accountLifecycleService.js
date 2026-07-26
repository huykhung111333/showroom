import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { ApiError } from "../middleware/errors.js";
import { deleteAvatar } from "./avatarService.js";
import { clearRecentlyViewed } from "./accountLibraryService.js";
import { profileMediaStorage } from "./profileMediaStorage.js";
import { recordAuditEvent } from "./audit.js";

/**
 * ACC-004 data export: everything a CUSTOMER's account currently holds that
 * is meaningfully "their data" — identity/preferences plus favorites and
 * view history. Excludes security-sensitive internals (password hash,
 * session tokens, audit trail) which are operational records, not personal
 * data the account holder needs a portable copy of.
 */
export async function exportCustomerData(userId, client) {
  const user = await client.user.findUnique({
    where: { id: userId },
    include: { profile: true },
  });
  if (!user || user.accountType !== "CUSTOMER") throw new ApiError(404, "Account not found");

  const [productFavorites, showroomFavorites, productHistory, showroomHistory] = await Promise.all([
    client.productFavorite.findMany({ where: { userId }, select: { productId: true, createdAt: true } }),
    client.showroomFavorite.findMany({ where: { userId }, select: { showroomId: true, createdAt: true } }),
    client.productViewHistory.findMany({ where: { userId }, select: { productId: true, lastViewedAt: true, viewCount: true } }),
    client.showroomViewHistory.findMany({ where: { userId }, select: { showroomId: true, lastViewedAt: true, viewCount: true } }),
  ]);

  return {
    exportedAt: new Date().toISOString(),
    account: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
      emailVerifiedAt: user.emailVerifiedAt,
    },
    profile: user.profile
      ? {
          locale: user.profile.locale,
          theme: user.profile.theme,
          timezone: user.profile.timezone,
          isHistoryEnabled: user.profile.isHistoryEnabled,
        }
      : null,
    favorites: {
      products: productFavorites.map((row) => ({ productId: row.productId, savedAt: row.createdAt })),
      showrooms: showroomFavorites.map((row) => ({ showroomId: row.showroomId, savedAt: row.createdAt })),
    },
    recentlyViewed: {
      products: productHistory.map((row) => ({ productId: row.productId, lastViewedAt: row.lastViewedAt, viewCount: row.viewCount })),
      showrooms: showroomHistory.map((row) => ({ showroomId: row.showroomId, lastViewedAt: row.lastViewedAt, viewCount: row.viewCount })),
    },
  };
}

/**
 * ACC-004 account closure. Requires the current password as a confirmation
 * step (mirrors changeOwnPassword). Soft-deletes: the User row is kept and
 * anonymized (frees the email/username for reuse, status becomes DISABLED)
 * rather than removed outright, and every AuditEvent already recorded keeps
 * its own point-in-time actor snapshot (actorEmail etc. are plain columns,
 * not a live foreign key), so the audit trail survives closure unchanged —
 * this satisfies the retained-audit requirement without a separate step.
 * Personal behavioral data (avatar, favorites, view history) that has no
 * value once the account is closed is deleted outright. Hard-deleting the
 * anonymized User row itself, if ever required, is a scheduled retention
 * concern (DATA-003/X5), not part of this immediate-closure action.
 * Favorites/history reference Product/Showroom rows the customer never
 * owned, so closing one account never deletes shared/referenced content.
 */
export async function closeCustomerAccount(userId, currentPassword, context, client, storage = profileMediaStorage) {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, passwordHash: true, accountType: true, status: true },
  });
  if (!user || user.accountType !== "CUSTOMER") throw new ApiError(404, "Account not found");
  if (user.status === "DISABLED") throw new ApiError(409, "This account is already closed");
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw new ApiError(401, "Current password is incorrect");
  }

  await deleteAvatar(userId, { client, storage });
  await clearRecentlyViewed(userId, client);
  await client.productFavorite.deleteMany({ where: { userId } });
  await client.showroomFavorite.deleteMany({ where: { userId } });

  const anonymizedEmail = `closed-${randomUUID()}@closed.invalid`;
  await client.$transaction([
    client.user.update({
      where: { id: userId },
      data: {
        email: anonymizedEmail,
        username: null,
        displayName: "Closed account",
        passwordHash: bcrypt.hashSync(randomUUID(), 10),
        avatarUrl: null,
        status: "DISABLED",
      },
    }),
    client.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    client.accountToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } }),
  ]);

  await recordAuditEvent({
    action: "auth.close_account",
    targetType: "User",
    targetId: userId,
    actor: { userId, email: user.email },
    success: true,
    requestId: context.requestId,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });
}
