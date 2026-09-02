import assert from "node:assert/strict";
import { test } from "node:test";

import {
  beginGoogleOAuth,
  completeGoogleOAuth,
  linkGoogleIdentity,
  normalizeReturnPath,
} from "../src/lib/googleOAuthService.js";

const config = {
  enabled: true,
  clientId: "client-id.apps.googleusercontent.com",
  clientSecret: "server-only-secret",
  cookieSecret: "a-very-long-server-only-cookie-signing-secret",
  tombstoneSecret: "another-long-server-only-tombstone-signing-secret",
  redirectUri: "http://localhost:4000/api/account/auth/google/callback",
  frontendBaseUrl: "http://localhost:5173",
  transactionTtlMs: 600_000,
};

test("Google OAuth begins with state, nonce and S256 PKCE while persisting only state hash", async () => {
  let created;
  const db = { oAuthTransaction: { create: async ({ data }) => { created = data; } } };
  const oauthClient = { generateAuthUrl: (options) => `https://accounts.google.test/auth?${new URLSearchParams(options)}` };

  const result = await beginGoogleOAuth({ returnTo: "https://attacker.invalid", config, client: db, oauthClient });
  const url = new URL(result.authorizationUrl);
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.ok(url.searchParams.get("state"));
  assert.ok(url.searchParams.get("nonce"));
  assert.notEqual(created.stateHash, url.searchParams.get("state"));
  assert.equal(created.returnPath, "/account");
  assert.doesNotMatch(JSON.stringify(created), /nonce|verifier|cookie/i);
});

test("Google OAuth consumes state once and creates a Google-only Customer only after verified ID token claims", async () => {
  const transactions = new Map();
  const db = {
    oAuthTransaction: {
      create: async ({ data }) => { transactions.set(data.stateHash, { ...data, usedAt: null, createdAt: new Date() }); },
      updateMany: async ({ where, data }) => {
        const transaction = transactions.get(where.stateHash);
        if (!transaction || transaction.usedAt || transaction.expiresAt <= where.expiresAt.gt) return { count: 0 };
        transaction.usedAt = data.usedAt;
        return { count: 1 };
      },
      findUnique: async ({ where }) => transactions.get(where.stateHash) ?? null,
    },
    accountIdentity: { findUnique: async () => null },
    closedGoogleIdentityTombstone: {
      deleteMany: async () => {},
      findFirst: async () => null,
    },
    user: {
      findUnique: async () => null,
      create: async ({ data }) => ({ id: "new-google-customer", ...data }),
    },
  };
  const beginClient = { generateAuthUrl: (options) => `https://accounts.google.test/auth?${new URLSearchParams(options)}` };
  const started = await beginGoogleOAuth({ returnTo: "/account", config, client: db, oauthClient: beginClient });
  const authorization = new URL(started.authorizationUrl);
  const browserTransaction = JSON.parse(Buffer.from(started.cookieValue.split(".")[0], "base64url").toString("utf8"));
  let getTokenCalled = false;
  const callbackClient = {
    getToken: async ({ code, codeVerifier }) => {
      getTokenCalled = true;
      assert.equal(code, "one-time-code");
      assert.equal(codeVerifier, browserTransaction.codeVerifier);
      return { tokens: { id_token: "verified-id-token" } };
    },
    verifyIdToken: async () => ({ getPayload: () => ({
      iss: "https://accounts.google.com",
      sub: "immutable-google-subject",
      email: "customer@example.com",
      email_verified: true,
      nonce: browserTransaction.nonce,
      azp: config.clientId,
      name: "Google Customer",
    }) }),
  };

  const completed = await completeGoogleOAuth({
    code: "one-time-code",
    state: authorization.searchParams.get("state"),
    cookieValue: started.cookieValue,
    config,
    context: {},
    client: db,
    oauthClient: callbackClient,
  });
  assert.equal(getTokenCalled, true);
  assert.equal(completed.userId, "new-google-customer");
  assert.equal(completed.isNewCustomer, true);
  assert.equal(completed.returnPath, "/account");

  await assert.rejects(
    completeGoogleOAuth({ code: "one-time-code", state: authorization.searchParams.get("state"), cookieValue: started.cookieValue, config, context: {}, client: db, oauthClient: callbackClient }),
    /could not be verified/,
  );
});

test("Google OAuth allowlists return destinations", () => {
  assert.equal(normalizeReturnPath("/"), "/");
  assert.equal(normalizeReturnPath("/account/security"), "/account/security");
  assert.equal(normalizeReturnPath("//attacker.invalid"), "/account");
});

test("Google OAuth binds an explicit account-link transaction to the current Customer", async () => {
  let created;
  const db = { oAuthTransaction: { create: async ({ data }) => { created = data; } } };
  const oauthClient = { generateAuthUrl: (options) => `https://accounts.google.test/auth?${new URLSearchParams(options)}` };

  await beginGoogleOAuth({
    returnTo: "/account/security",
    purpose: "LINK",
    userId: "current-customer",
    sessionId: "current-session",
    config,
    client: db,
    oauthClient,
  });

  assert.equal(created.purpose, "LINK");
  assert.equal(created.userId, "current-customer");
  assert.equal(created.sessionId, "current-session");
  assert.equal(created.returnPath, "/account/security");
});

test("Google linking binds only a verified subject to the authenticated Customer and never changes email", async () => {
  let created;
  const db = {
    $transaction: async (callback) => callback(db),
    user: { updateMany: async () => ({ count: 1 }) },
    accountIdentity: {
      findUnique: async () => null,
      create: async ({ data }) => { created = data; },
    },
    closedGoogleIdentityTombstone: {
      deleteMany: async () => {},
      findFirst: async () => null,
    },
  };

  const result = await linkGoogleIdentity({
    userId: "current-customer",
    identity: { subject: "immutable-google-subject", email: "changed@example.com" },
    config,
    client: db,
  });

  assert.deepEqual(result, { linked: true });
  assert.deepEqual(created, {
    userId: "current-customer",
    provider: "GOOGLE",
    subject: "immutable-google-subject",
  });
});

test("Google account closure requests a fresh authentication claim and refuses an older Google session", async () => {
  const transactions = new Map();
  const now = new Date("2026-08-31T15:00:00.000Z");
  const db = {
    oAuthTransaction: {
      create: async ({ data }) => { transactions.set(data.stateHash, { ...data, usedAt: null, createdAt: now }); },
      findUnique: async ({ where }) => transactions.get(where.stateHash) ?? null,
      updateMany: async ({ where, data }) => {
        const transaction = transactions.get(where.stateHash);
        if (!transaction || transaction.usedAt || transaction.expiresAt <= where.expiresAt.gt) return { count: 0 };
        transaction.usedAt = data.usedAt;
        return { count: 1 };
      },
    },
  };
  let authorizationOptions;
  const beginClient = { generateAuthUrl: (options) => { authorizationOptions = options; return `https://accounts.google.test/auth?${new URLSearchParams(options)}`; } };
  const started = await beginGoogleOAuth({ purpose: "CLOSE", userId: "google-only-customer", sessionId: "current-session", config, client: db, now, oauthClient: beginClient });
  const browserTransaction = JSON.parse(Buffer.from(started.cookieValue.split(".")[0], "base64url").toString("utf8"));

  assert.equal(authorizationOptions.prompt, "select_account");
  assert.match(authorizationOptions.claims, /auth_time/);
  const callbackClient = {
    getToken: async () => ({ tokens: { id_token: "verified-id-token" } }),
    verifyIdToken: async () => ({ getPayload: () => ({
      iss: "https://accounts.google.com",
      sub: "immutable-google-subject",
      email: "customer@example.com",
      email_verified: true,
      nonce: browserTransaction.nonce,
      azp: config.clientId,
      auth_time: Math.floor(now.getTime() / 1000),
    }) }),
  };
  const state = new URL(started.authorizationUrl).searchParams.get("state");
  const result = await completeGoogleOAuth({ code: "one-time-code", state, cookieValue: started.cookieValue, config, client: db, now, oauthClient: callbackClient });
  assert.equal(result.purpose, "CLOSE");
  assert.equal(result.userId, "google-only-customer");
  assert.equal(result.sessionId, "current-session");

  const staleStart = await beginGoogleOAuth({ purpose: "CLOSE", userId: "google-only-customer", sessionId: "current-session", config, client: db, now, oauthClient: beginClient });
  const staleCookie = JSON.parse(Buffer.from(staleStart.cookieValue.split(".")[0], "base64url").toString("utf8"));
  callbackClient.verifyIdToken = async () => ({ getPayload: () => ({
    iss: "https://accounts.google.com", sub: "immutable-google-subject", email: "customer@example.com", email_verified: true,
    nonce: staleCookie.nonce, azp: config.clientId, auth_time: Math.floor((now.getTime() - 61_000) / 1000),
  }) });
  await assert.rejects(
    completeGoogleOAuth({ code: "stale-code", state: new URL(staleStart.authorizationUrl).searchParams.get("state"), cookieValue: staleStart.cookieValue, config, client: db, now, oauthClient: callbackClient }),
    /reauthentication could not be verified/,
  );
});

test("Google linking rejects a subject retained from a recently closed account", async () => {
  const db = {
    $transaction: async (callback) => callback(db),
    user: { updateMany: async () => ({ count: 1 }) },
    accountIdentity: { findUnique: async () => null, create: async () => assert.fail("must not link") },
    closedGoogleIdentityTombstone: {
      deleteMany: async () => {},
      findFirst: async () => ({ expiresAt: new Date("2030-01-01T00:00:00.000Z") }),
    },
  };
  await assert.rejects(
    linkGoogleIdentity({ userId: "current-customer", identity: { subject: "closed-subject" }, config, client: db }),
    /recently closed/,
  );
});
