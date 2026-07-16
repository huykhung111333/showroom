import { ApiError } from "../middleware/errors.js";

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
      locale: true,
      theme: true,
      timezone: true,
      isHistoryEnabled: true,
    },
  },
};

export async function getProfilePayload(userId, client) {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: PROFILE_USER_SELECT,
  });
  if (!user) throw new ApiError(404, "Profile not found");
  return serializeProfile(user);
}

export async function updateProfile(userId, input, client) {
  return client.$transaction(async (tx) => {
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

    return getProfilePayload(userId, tx);
  });
}

function serializeProfile(user) {
  const membership = user.memberships?.[0] ?? null;
  const profile = user.profile ?? DEFAULT_PROFILE;
  return {
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      accountType: user.accountType,
      status: user.status,
      avatarUrl: null,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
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
