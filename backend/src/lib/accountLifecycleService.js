import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { ApiError } from "../middleware/errors.js";
import { attemptProfileMediaCleanupByKey } from "./avatarService.js";
import { profileMediaStorage } from "./profileMediaStorage.js";
import { recordAuditEvent } from "./audit.js";
import { googleSubjectTombstoneData } from "./googleIdentityTombstoneService.js";

/**
 * ACC-004 data export: everything a CUSTOMER's account currently holds that
 * is meaningfully "their data" — identity/preferences, favorites, view
 * history, and authored Community content. Excludes security-sensitive internals (password hash,
 * session tokens, audit trail) which are operational records, not personal
 * data the account holder needs a portable copy of.
 */
export async function exportCustomerData(userId, client) {
  const user = await client.user.findUnique({
    where: { id: userId },
    include: { profile: true },
  });
  if (!user || user.accountType !== "CUSTOMER") throw new ApiError(404, "Account not found");

  const [productFavorites, showroomFavorites, productHistory, showroomHistory, productReviews, showroomComments] = await Promise.all([
    client.productFavorite.findMany({ where: { userId }, select: { productId: true, createdAt: true } }),
    client.showroomFavorite.findMany({ where: { userId }, select: { showroomId: true, createdAt: true } }),
    client.productViewHistory.findMany({ where: { userId }, select: { productId: true, lastViewedAt: true, viewCount: true } }),
    client.showroomViewHistory.findMany({ where: { userId }, select: { showroomId: true, lastViewedAt: true, viewCount: true } }),
    client.productReview.findMany({
      where: { userId },
      select: { id: true, productId: true, rating: true, body: true, status: true, moderationReason: true, createdAt: true, updatedAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
    client.showroomComment.findMany({
      where: { userId },
      select: { id: true, showroomId: true, body: true, status: true, moderationReason: true, createdAt: true, updatedAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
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
    community: {
      productReviews,
      showroomComments,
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
 * value once the account is closed is deleted outright. Authored Community
 * bodies and review ratings are removed immediately and their rows retain only
 * the deletion state, while reports and moderation/audit records remain for
 * the documented retention period. Hard-deleting the
 * anonymized User row itself, if ever required, is a scheduled retention
 * concern (DATA-003/X5), not part of this immediate-closure action.
 * Favorites/history reference Product/Showroom rows the customer never
 * owned, so closing one account never deletes shared/referenced content.
 */
export async function closeCustomerAccount(userId, currentPassword, context, client, storage = profileMediaStorage, googleConfig = null) {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, passwordHash: true, accountType: true, status: true },
  });
  if (!user || user.accountType !== "CUSTOMER") throw new ApiError(404, "Account not found");
  if (user.status === "DISABLED") throw new ApiError(409, "This account is already closed");
  if (!user.passwordHash) {
    throw new ApiError(409, "Google reauthentication is required to close this account", {
      code: "GOOGLE_REAUTH_REQUIRED",
    });
  }
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw new ApiError(401, "Current password is incorrect");
  }
  await closeValidatedCustomerAccount(user, context, client, storage, googleConfig);
}

export async function closeCustomerAccountWithGoogleReauthentication(userId, subject, context, client, storage = profileMediaStorage, googleConfig = null) {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, passwordHash: true, accountType: true, status: true },
  });
  if (!user || user.accountType !== "CUSTOMER") throw new ApiError(404, "Account not found");
  if (user.status === "DISABLED") throw new ApiError(409, "This account is already closed");

  const identity = await client.accountIdentity.findUnique({
    where: { provider_subject: { provider: "GOOGLE", subject } },
    select: { userId: true },
  });
  if (!identity || identity.userId !== userId) {
    throw new ApiError(401, "Google reauthentication could not be verified");
  }
  await closeValidatedCustomerAccount(user, context, client, storage, googleConfig);
}

async function closeValidatedCustomerAccount(user, context, client, storage, googleConfig) {
  const anonymizedEmail = `closed-${randomUUID()}@closed.invalid`;
  const now = new Date();
  let avatarKey = null;
  await client.$transaction(async (tx) => {
    // This update takes the User row lock before any dependent personal data
    // is touched. A concurrent Google callback must use the same active-row
    // guard, so it either commits first and is revoked here or fails closed.
    const closed = await tx.user.updateMany({
      where: { id: user.id, accountType: "CUSTOMER", status: "ACTIVE" },
      data: {
        email: anonymizedEmail,
        username: null,
        displayName: "Closed account",
        passwordHash: bcrypt.hashSync(randomUUID(), 10),
        avatarUrl: null,
        status: "DISABLED",
      },
    });
    if (closed.count !== 1) throw new ApiError(409, "This account is already closed");

    const googleIdentities = await tx.accountIdentity.findMany({
      where: { userId: user.id, provider: "GOOGLE" },
      select: { subject: true },
    });
    if (googleIdentities.length && !googleConfig?.tombstoneSecret) {
      throw new ApiError(503, "Google identity retention is not configured");
    }

    const profile = await tx.userProfile.findUnique({ where: { userId: user.id }, select: { avatarKey: true } });
    avatarKey = profile?.avatarKey ?? null;
    if (avatarKey) {
      const cleared = await tx.userProfile.updateMany({ where: { userId: user.id, avatarKey }, data: { avatarKey: null } });
      if (cleared.count) {
        await tx.profileMediaCleanup.upsert({
          where: { objectKey: avatarKey },
          create: { objectKey: avatarKey, reason: "DELETED_AVATAR" },
          update: {},
        });
      }
    }

    await Promise.all([
      tx.productViewHistory.deleteMany({ where: { userId: user.id } }),
      tx.showroomViewHistory.deleteMany({ where: { userId: user.id } }),
      tx.productFavorite.deleteMany({ where: { userId: user.id } }),
      tx.showroomFavorite.deleteMany({ where: { userId: user.id } }),
      tx.productReview.updateMany({
        where: { userId: user.id },
        data: { body: "", rating: null, status: "DELETED_BY_AUTHOR" },
      }),
      tx.showroomComment.updateMany({
        where: { userId: user.id },
        data: { body: "", status: "DELETED_BY_AUTHOR" },
      }),
      tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } }),
      tx.accountToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: now } }),
      tx.oAuthTransaction.deleteMany({ where: { userId: user.id } }),
    ]);
    for (const { subject } of googleIdentities) {
      const data = googleSubjectTombstoneData(subject, googleConfig, now);
      await tx.closedGoogleIdentityTombstone.upsert({
        where: { keyVersion_subjectHash: { keyVersion: data.keyVersion, subjectHash: data.subjectHash } },
        create: data,
        update: { expiresAt: data.expiresAt },
      });
    }
    await tx.accountIdentity.deleteMany({ where: { userId: user.id, provider: "GOOGLE" } });
  });

  if (avatarKey) void attemptProfileMediaCleanupByKey(avatarKey, { client, storage }).catch(() => {});

  await recordAuditEvent({
    action: "auth.close_account",
    targetType: "User",
    targetId: user.id,
    actor: { userId: user.id, email: user.email },
    success: true,
    requestId: context.requestId,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });
}
