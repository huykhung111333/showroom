const FEATURE_FLAGS = Object.freeze({
  CUSTOMER_REGISTRATION_ENABLED: "customerRegistrationEnabled",
  CUSTOMER_GOOGLE_AUTH_ENABLED: "customerGoogleAuthEnabled",
  CUSTOMER_COMMUNITY_ENABLED: "customerCommunityEnabled",
  ACCOUNT_PROFILE_ENABLED: "accountProfileEnabled",
  PROFILE_AVATAR_ENABLED: "profileAvatarEnabled",
  ACCOUNT_LIBRARY_ENABLED: "accountLibraryEnabled",
  ACCOUNT_HISTORY_ENABLED: "accountHistoryEnabled",
});

const RATE_LIMITS = Object.freeze({
  CUSTOMER_REGISTRATION_PER_HOUR_IP: ["customerRegistrationPerHourIp", 5],
  CUSTOMER_REGISTRATION_PER_HOUR_EMAIL: ["customerRegistrationPerHourEmail", 3],
  PROFILE_MUTATION_PER_HOUR_USER: ["profileMutationPerHourUser", 20],
  PROFILE_PASSWORD_PER_HOUR_USER: ["profilePasswordPerHourUser", 5],
  PROFILE_AVATAR_INIT_PER_HOUR_USER: ["profileAvatarInitPerHourUser", 10],
  PROFILE_AVATAR_INIT_PER_HOUR_IP: ["profileAvatarInitPerHourIp", 20],
  PROFILE_AVATAR_COMPLETE_PER_HOUR_USER: ["profileAvatarCompletePerHourUser", 30],
  ACCOUNT_LIBRARY_MUTATION_PER_MINUTE_USER: ["accountLibraryMutationPerMinuteUser", 60],
  EMAIL_VERIFICATION_RESEND_PER_HOUR_EMAIL: ["emailVerificationResendPerHourEmail", 3],
  PASSWORD_RESET_REQUEST_PER_HOUR_EMAIL: ["passwordResetRequestPerHourEmail", 3],
  PASSWORD_RESET_REQUEST_PER_HOUR_IP: ["passwordResetRequestPerHourIp", 10],
  GOOGLE_OAUTH_START_PER_MINUTE_IP: ["googleOAuthStartPerMinuteIp", 20],
  COMMUNITY_CREATE_PER_HOUR_USER: ["communityCreatePerHourUser", 10],
  COMMUNITY_CREATE_PER_HOUR_IP: ["communityCreatePerHourIp", 20],
  COMMUNITY_UPDATE_PER_HOUR_USER: ["communityUpdatePerHourUser", 20],
  COMMUNITY_REPORT_PER_HOUR_USER: ["communityReportPerHourUser", 10],
  COMMUNITY_REPORT_PER_HOUR_IP: ["communityReportPerHourIp", 20],
});

export function parseAccountFeatureConfig(env = process.env, storageCapabilities = {}) {
  const features = {};
  for (const [envName, configName] of Object.entries(FEATURE_FLAGS)) {
    features[configName] = parseBooleanFlag(env[envName], envName);
  }

  const rateLimits = {};
  for (const [envName, [configName, fallback]] of Object.entries(RATE_LIMITS)) {
    rateLimits[configName] = parseBoundedInteger(env[envName], envName, fallback);
  }

  assertFeatureDependencies(features, storageCapabilities);
  return { features, rateLimits };
}

export function serializeAccountCapabilities(config) {
  return {
    customerRegistrationEnabled: Boolean(config.features.customerRegistrationEnabled),
    customerGoogleAuthEnabled: Boolean(config.features.customerGoogleAuthEnabled),
    customerCommunityEnabled: Boolean(config.features.customerCommunityEnabled),
    accountProfileEnabled: Boolean(config.features.accountProfileEnabled),
    profileAvatarEnabled: Boolean(config.features.profileAvatarEnabled),
    accountLibraryEnabled: Boolean(config.features.accountLibraryEnabled),
    accountHistoryEnabled: Boolean(config.features.accountHistoryEnabled),
  };
}

function parseBooleanFlag(value, name) {
  if (value == null || value === "") return false;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new Error(`${name} must be true or false`);
}

function parseBoundedInteger(value, name, fallback) {
  if (value == null || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10_000) {
    throw new Error(`${name} must be an integer from 1 to 10000`);
  }
  return parsed;
}

function assertFeatureDependencies(features, storageCapabilities) {
  if (features.customerGoogleAuthEnabled && !features.accountProfileEnabled) {
    throw new Error("CUSTOMER_GOOGLE_AUTH_ENABLED requires ACCOUNT_PROFILE_ENABLED");
  }

  if (features.profileAvatarEnabled && !features.accountProfileEnabled) {
    throw new Error("PROFILE_AVATAR_ENABLED requires ACCOUNT_PROFILE_ENABLED");
  }

  if (features.profileAvatarEnabled) {
    const canWrite = storageCapabilities.profileMediaWrite === true;
    const canReadPrivately =
      storageCapabilities.signedRead === true || storageCapabilities.authenticatedRead === true;
    if (!canWrite || !canReadPrivately) {
      throw new Error(
        "PROFILE_AVATAR_ENABLED requires writable profile media and a private read capability",
      );
    }
  }

  if (
    features.accountHistoryEnabled &&
    (!features.accountLibraryEnabled || !features.accountProfileEnabled)
  ) {
    throw new Error(
      "ACCOUNT_HISTORY_ENABLED requires ACCOUNT_LIBRARY_ENABLED and ACCOUNT_PROFILE_ENABLED",
    );
  }
}
