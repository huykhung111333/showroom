import { ApiError } from "../middleware/errors.js";
import { profileMediaStorage } from "./profileMediaStorage.js";

const DEFAULT_PROFILE = Object.freeze({
  locale: "vi",
  theme: "system",
  timezone: "Asia/Ho_Chi_Minh",
  isHistoryEnabled: true,
});

const PROFILE_USER_SELECT = {
  id: true,
  email: true,
  displayName: true,
  passwordHash: true,
  accountType: true,
  status: true,
  createdAt: true,
  lastLoginAt: true,
  systemRoles: { select: { role: true } },
  memberships: {
    where: { status: "ACTIVE", organization: { status: "ACTIVE" } },
    take: 1,
    select: {
      role: true,
      organization: { select: { id: true, name: true, slug: true } },
    },
  },
  profile: {
    select: {
      avatarKey: true,
      locale: true,
      theme: true,
      timezone: true,
      isHistoryEnabled: true,
    },
  },
  accountIdentities: {
    where: { provider: "GOOGLE" },
    select: { id: true },
    take: 1,
  },
};

export async function getProfilePayload(userId, client, storage = profileMediaStorage) {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: PROFILE_USER_SELECT,
  });
  if (!user) throw new ApiError(404, "Profile not found");
  return serializeProfile(user, storage);
}

export async function updateProfile(userId, input, client, storage = profileMediaStorage) {
  const user = await client.$transaction(async (tx) => {
    if (input.displayName !== undefined) {
      await tx.user.update({
        where: { id: userId },
        data: { displayName: input.displayName },
      });
    }

    const profileData = Object.fromEntries(
      ["locale", "theme", "timezone", "isHistoryEnabled"]
        .filter((key) => input[key] !== undefined)
        .map((key) => [key, input[key]]),
    );
    await tx.userProfile.upsert({
      where: { userId },
      create: { userId, ...profileData },
      update: profileData,
    });

    if (input.isHistoryEnabled === false) {
      await tx.productViewHistory.deleteMany({ where: { userId } });
      await tx.showroomViewHistory.deleteMany({ where: { userId } });
    }

    const updated = await tx.user.findUnique({ where: { id: userId }, select: PROFILE_USER_SELECT });
    if (!updated) throw new ApiError(404, "Profile not found");
    return updated;
  });
  return serializeProfile(user, storage);
}

async function serializeProfile(user, storage) {
  const membership = user.memberships?.[0] ?? null;
  const profile = user.profile ?? DEFAULT_PROFILE;
  return {
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      accountType: user.accountType,
      status: user.status,
      avatarUrl: await resolveAvatarUrl(profile.avatarKey, storage),
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
    },
    authentication: {
      hasPassword: Boolean(user.passwordHash),
      googleLinked: Boolean(user.accountIdentities?.length),
    },
    profile: {
      locale: profile.locale,
      theme: profile.theme,
      timezone: profile.timezone,
      isHistoryEnabled: profile.isHistoryEnabled,
    },
    systemRoles: user.systemRoles.map((assignment) => assignment.role),
    organization: membership?.organization ?? null,
    organizationRole: membership?.role ?? null,
  };
}

export async function resolveAvatarUrl(avatarKey, storage) {
  if (!avatarKey) return null;
  try {
    if (storage.capabilities.signedRead) {
      return (await storage.createPresignedRead(avatarKey)).url;
    }
    return storage.capabilities.authenticatedRead ? "/api/profile/avatar-content" : null;
  } catch {
    // Profile identity/preferences stay readable when private storage degrades;
    // the clients render initials until the provider recovers.
    return null;
  }
}
