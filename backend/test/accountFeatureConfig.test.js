import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";

import {
  parseAccountFeatureConfig,
  serializeAccountCapabilities,
} from "../src/lib/accountFeatureConfig.js";
import { createAccountCapabilitiesRouter } from "../src/routes/accountCapabilitiesRoutes.js";

const PROFILE_MEDIA_CAPABILITIES = {
  profileMediaWrite: true,
  signedRead: true,
  authenticatedRead: false,
};

test("feature flags default false and rate overrides use the locked defaults", () => {
  const config = parseAccountFeatureConfig({}, {});

  assert.deepEqual(config.features, {
    customerRegistrationEnabled: false,
    customerGoogleAuthEnabled: false,
    customerCommunityEnabled: false,
    accountProfileEnabled: false,
    profileAvatarEnabled: false,
    accountLibraryEnabled: false,
    accountHistoryEnabled: false,
  });
  assert.deepEqual(config.rateLimits, {
    customerRegistrationPerHourIp: 5,
    customerRegistrationPerHourEmail: 3,
    profileMutationPerHourUser: 20,
    profilePasswordPerHourUser: 5,
    profileAvatarInitPerHourUser: 10,
    profileAvatarInitPerHourIp: 20,
    profileAvatarCompletePerHourUser: 30,
    accountLibraryMutationPerMinuteUser: 60,
    emailVerificationResendPerHourEmail: 3,
    passwordResetRequestPerHourEmail: 3,
    passwordResetRequestPerHourIp: 10,
    googleOAuthStartPerMinuteIp: 20,
    communityCreatePerHourUser: 10,
    communityCreatePerHourIp: 20,
    communityUpdatePerHourUser: 20,
    communityReportPerHourUser: 10,
    communityReportPerHourIp: 20,
  });
});

test("parses enabled flags and bounded integer overrides", () => {
  const config = parseAccountFeatureConfig(
    {
      CUSTOMER_REGISTRATION_ENABLED: "true",
      CUSTOMER_GOOGLE_AUTH_ENABLED: "true",
      CUSTOMER_COMMUNITY_ENABLED: "true",
      ACCOUNT_PROFILE_ENABLED: "true",
      PROFILE_AVATAR_ENABLED: "true",
      ACCOUNT_LIBRARY_ENABLED: "true",
      ACCOUNT_HISTORY_ENABLED: "true",
      CUSTOMER_REGISTRATION_PER_HOUR_IP: "11",
      CUSTOMER_REGISTRATION_PER_HOUR_EMAIL: "12",
      PROFILE_MUTATION_PER_HOUR_USER: "13",
      PROFILE_PASSWORD_PER_HOUR_USER: "14",
      PROFILE_AVATAR_INIT_PER_HOUR_USER: "15",
      PROFILE_AVATAR_INIT_PER_HOUR_IP: "16",
      PROFILE_AVATAR_COMPLETE_PER_HOUR_USER: "17",
      ACCOUNT_LIBRARY_MUTATION_PER_MINUTE_USER: "18",
      EMAIL_VERIFICATION_RESEND_PER_HOUR_EMAIL: "19",
      PASSWORD_RESET_REQUEST_PER_HOUR_EMAIL: "20",
      PASSWORD_RESET_REQUEST_PER_HOUR_IP: "21",
      COMMUNITY_CREATE_PER_HOUR_USER: "22",
      COMMUNITY_CREATE_PER_HOUR_IP: "23",
      COMMUNITY_UPDATE_PER_HOUR_USER: "24",
      COMMUNITY_REPORT_PER_HOUR_USER: "25",
      COMMUNITY_REPORT_PER_HOUR_IP: "26",
    },
    PROFILE_MEDIA_CAPABILITIES,
  );

  assert.ok(Object.values(config.features).every((value) => value === true));
  assert.deepEqual(Object.values(config.rateLimits), [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 20, 22, 23, 24, 25, 26]);
});

test("rejects invalid booleans and rate overrides outside 1..10000", () => {
  assert.throws(() => parseAccountFeatureConfig({ ACCOUNT_PROFILE_ENABLED: "yes" }, {}));
  assert.throws(() => parseAccountFeatureConfig({ PROFILE_PASSWORD_PER_HOUR_USER: "0" }, {}));
  assert.throws(() => parseAccountFeatureConfig({ PROFILE_PASSWORD_PER_HOUR_USER: "10001" }, {}));
  assert.throws(() => parseAccountFeatureConfig({ PROFILE_PASSWORD_PER_HOUR_USER: "1.5" }, {}));
});

test("avatar requires profile plus writable profile media and a private read capability", () => {
  assert.throws(() =>
    parseAccountFeatureConfig({ PROFILE_AVATAR_ENABLED: "true" }, PROFILE_MEDIA_CAPABILITIES),
  );
  assert.throws(() =>
    parseAccountFeatureConfig(
      { ACCOUNT_PROFILE_ENABLED: "true", PROFILE_AVATAR_ENABLED: "true" },
      { profileMediaWrite: false, signedRead: true, authenticatedRead: false },
    ),
  );
  assert.throws(() =>
    parseAccountFeatureConfig(
      { ACCOUNT_PROFILE_ENABLED: "true", PROFILE_AVATAR_ENABLED: "true" },
      { profileMediaWrite: true, signedRead: false, authenticatedRead: false },
    ),
  );
  assert.equal(
    parseAccountFeatureConfig(
      { ACCOUNT_PROFILE_ENABLED: "true", PROFILE_AVATAR_ENABLED: "true" },
      { profileMediaWrite: true, signedRead: false, authenticatedRead: true },
    ).features.profileAvatarEnabled,
    true,
  );
});

test("history requires both profile and library", () => {
  assert.throws(() => parseAccountFeatureConfig({ ACCOUNT_HISTORY_ENABLED: "true" }, {}));
  assert.throws(() =>
    parseAccountFeatureConfig(
      { ACCOUNT_PROFILE_ENABLED: "true", ACCOUNT_HISTORY_ENABLED: "true" },
      {},
    ),
  );
  const config = parseAccountFeatureConfig(
    {
      ACCOUNT_PROFILE_ENABLED: "true",
      ACCOUNT_LIBRARY_ENABLED: "true",
      ACCOUNT_HISTORY_ENABLED: "true",
    },
    {},
  );
  assert.equal(config.features.accountHistoryEnabled, true);
});

test("Google Customer sign-in requires the authenticated profile surface for safe linking and closure", () => {
  assert.throws(
    () => parseAccountFeatureConfig({ CUSTOMER_GOOGLE_AUTH_ENABLED: "true" }),
    /CUSTOMER_GOOGLE_AUTH_ENABLED requires ACCOUNT_PROFILE_ENABLED/,
  );
});

test("public-read-only storage reports avatar false and serialization contains only feature booleans", () => {
  const config = parseAccountFeatureConfig({}, {
    profileMediaWrite: false,
    signedRead: false,
    authenticatedRead: false,
  });
  const capabilities = serializeAccountCapabilities(config);

  assert.deepEqual(capabilities, {
    customerRegistrationEnabled: false,
    customerGoogleAuthEnabled: false,
    customerCommunityEnabled: false,
    accountProfileEnabled: false,
    profileAvatarEnabled: false,
    accountLibraryEnabled: false,
    accountHistoryEnabled: false,
  });
  assert.ok(Object.values(capabilities).every((value) => typeof value === "boolean"));
});

test("anonymous capabilities endpoint is cacheable for at most 60 seconds", async (t) => {
  const config = parseAccountFeatureConfig({ CUSTOMER_REGISTRATION_ENABLED: "true" }, {});
  const app = express();
  app.use("/api/account/capabilities", createAccountCapabilitiesRouter(config));
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, "listening");

  const response = await fetch(
    `http://127.0.0.1:${server.address().port}/api/account/capabilities`,
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control") ?? "", /public/);
  const maxAge = Number(response.headers.get("cache-control")?.match(/max-age=(\d+)/)?.[1]);
  assert.ok(maxAge >= 0 && maxAge <= 60);
  assert.deepEqual(await response.json(), serializeAccountCapabilities(config));
});
