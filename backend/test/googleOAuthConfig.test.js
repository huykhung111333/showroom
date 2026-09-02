import assert from "node:assert/strict";
import { test } from "node:test";

import { parseGoogleOAuthConfig } from "../src/lib/googleOAuthConfig.js";

test("Google OAuth stays disabled without configuration", () => {
  assert.deepEqual(parseGoogleOAuthConfig({}), { enabled: false });
});

test("Google OAuth accepts a prior tombstone key only during an explicit rotation window", () => {
  const config = parseGoogleOAuthConfig({
    CUSTOMER_GOOGLE_AUTH_ENABLED: "true",
    GOOGLE_OAUTH_CLIENT_ID: "client-id.apps.googleusercontent.com",
    GOOGLE_OAUTH_CLIENT_SECRET: "server-only-secret",
    GOOGLE_OAUTH_REDIRECT_URI: "http://localhost:4000/api/account/auth/google/callback",
    GOOGLE_OAUTH_COOKIE_SECRET: "a-very-long-server-only-cookie-signing-secret",
    GOOGLE_IDENTITY_TOMBSTONE_SECRET: "another-long-server-only-tombstone-signing-secret",
    GOOGLE_IDENTITY_TOMBSTONE_KEY_VERSION: "2026-09",
    GOOGLE_IDENTITY_TOMBSTONE_PREVIOUS_SECRET: "previous-long-server-only-tombstone-signing-secret",
    GOOGLE_IDENTITY_TOMBSTONE_PREVIOUS_KEY_VERSION: "2026-08",
    FRONTEND_BASE_URL: "http://localhost:5173",
  });
  assert.deepEqual(config.tombstoneKeys.map(({ keyVersion }) => keyVersion), ["2026-09", "2026-08"]);
});

test("enabled Google OAuth requires its complete server-only configuration", () => {
  assert.throws(
    () => parseGoogleOAuthConfig({ CUSTOMER_GOOGLE_AUTH_ENABLED: "true" }),
    /GOOGLE_OAUTH_CLIENT_ID/,
  );
});

test("Google OAuth accepts an HTTPS callback and keeps its secret out of public capability data", () => {
  const config = parseGoogleOAuthConfig({
    CUSTOMER_GOOGLE_AUTH_ENABLED: "true",
    GOOGLE_OAUTH_CLIENT_ID: "client-id.apps.googleusercontent.com",
    GOOGLE_OAUTH_CLIENT_SECRET: "server-only-secret",
    GOOGLE_OAUTH_REDIRECT_URI: "https://vuherastudio.cloud/api/account/auth/google/callback",
    GOOGLE_OAUTH_COOKIE_SECRET: "a-very-long-server-only-cookie-signing-secret",
    GOOGLE_IDENTITY_TOMBSTONE_SECRET: "another-long-server-only-tombstone-signing-secret",
    FRONTEND_BASE_URL: "https://vuherastudio.cloud",
  });

  assert.equal(config.enabled, true);
  assert.equal(config.redirectUri, "https://vuherastudio.cloud/api/account/auth/google/callback");
  assert.equal(config.frontendBaseUrl, "https://vuherastudio.cloud");
  assert.equal(config.transactionTtlMs, 10 * 60 * 1000);
  assert.equal(JSON.stringify(config.public), JSON.stringify({ enabled: true }));
  assert.doesNotMatch(JSON.stringify(config.public), /secret|client-id/i);
});
