import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { ApiError } from "../middleware/errors.js";
import prisma from "./prisma.js";
import { assertGoogleSubjectAvailable } from "./googleIdentityTombstoneService.js";

export const GOOGLE_OAUTH_COOKIE_NAME = "showroom_google_oauth";
const GOOGLE_PROVIDER = "GOOGLE";
const GOOGLE_SCOPES = ["openid", "email", "profile"];
const OAUTH_PURPOSES = new Set(["LOGIN", "LINK", "CLOSE"]);

export function createGoogleOAuthClient(config) {
  return new OAuth2Client({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: config.redirectUri,
  });
}

export async function beginGoogleOAuth({
  returnTo,
  purpose = "LOGIN",
  userId = null,
  sessionId = null,
  config,
  client = prisma,
  now = new Date(),
  oauthClient = createGoogleOAuthClient(config),
}) {
  const transactionPurpose = parsePurpose(purpose);
  const transactionUserId = transactionPurpose === "LOGIN" ? null : requiredCustomerId(userId);
  const transactionSessionId = transactionPurpose === "LOGIN" ? null : requiredSessionId(sessionId);
  const normalizedReturnPath = normalizeReturnPath(returnTo);
  const state = randomToken();
  const nonce = randomToken();
  const codeVerifier = randomToken(64);
  await client.oAuthTransaction.create({
    data: {
      stateHash: hashValue(state),
      purpose: transactionPurpose,
      userId: transactionUserId,
      sessionId: transactionSessionId,
      returnPath: normalizedReturnPath,
      expiresAt: new Date(now.getTime() + config.transactionTtlMs),
    },
  });

  const cookieValue = signBrowserTransaction({ state, nonce, codeVerifier }, config.cookieSecret);
  const url = oauthClient.generateAuthUrl({
    response_type: "code",
    scope: GOOGLE_SCOPES,
    state,
    nonce,
    code_challenge: base64Url(createHash("sha256").update(codeVerifier).digest()),
    code_challenge_method: "S256",
    ...(transactionPurpose === "CLOSE" ? {
      prompt: "select_account",
      claims: JSON.stringify({ id_token: { auth_time: { essential: true } } }),
    } : {}),
  });
  return { authorizationUrl: url, cookieValue };
}

export async function completeGoogleOAuth({ code, state, cookieValue, config, client = prisma, now = new Date(), oauthClient = createGoogleOAuthClient(config) }) {
  const transaction = verifyBrowserTransaction(cookieValue, config.cookieSecret);
  if (!transaction || transaction.state !== state) throw new ApiError(400, "Google sign-in could not be verified.");

  const storedTransaction = await client.oAuthTransaction.findUnique({
    where: { stateHash: hashValue(state) },
    select: { purpose: true, returnPath: true, userId: true, sessionId: true, createdAt: true },
  });
  if (!storedTransaction || !OAUTH_PURPOSES.has(storedTransaction.purpose ?? "LOGIN")) {
    throw new ApiError(400, "Google sign-in could not be verified.");
  }

  const consumed = await client.oAuthTransaction.updateMany({
    where: { stateHash: hashValue(state), usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  if (consumed.count !== 1) throw new ApiError(400, "Google sign-in could not be verified.");

  let tokens;
  try {
    ({ tokens } = await oauthClient.getToken({ code, codeVerifier: transaction.codeVerifier }));
  } catch {
    throw new ApiError(400, "Google sign-in could not be verified.");
  }
  if (!tokens?.id_token) throw new ApiError(400, "Google sign-in could not be verified.");

  let payload;
  try {
    const ticket = await oauthClient.verifyIdToken({ idToken: tokens.id_token, audience: config.clientId });
    payload = ticket.getPayload();
  } catch {
    throw new ApiError(400, "Google sign-in could not be verified.");
  }
  const purpose = storedTransaction.purpose ?? "LOGIN";
  const identity = validateGooglePayload(payload, transaction.nonce, config.clientId, {
    minimumAuthTime: purpose === "CLOSE" ? storedTransaction.createdAt : null,
  });
  if (purpose !== "LOGIN" && (!storedTransaction.userId || !storedTransaction.sessionId)) {
    throw new ApiError(400, "Google sign-in could not be verified.");
  }
  if (purpose === "LOGIN") {
    const result = await resolveGoogleCustomer(identity, config, client);
    return { ...result, purpose, returnPath: storedTransaction.returnPath };
  }
  return { identity, purpose, userId: storedTransaction.userId, sessionId: storedTransaction.sessionId, returnPath: storedTransaction.returnPath };
}

function validateGooglePayload(payload, nonce, clientId, { minimumAuthTime = null } = {}) {
  const issuerValid = payload?.iss === "https://accounts.google.com" || payload?.iss === "accounts.google.com";
  if (
    !issuerValid ||
    typeof payload?.sub !== "string" ||
    !payload.sub ||
    typeof payload?.email !== "string" ||
    !payload.email ||
    payload.email_verified !== true ||
    payload.nonce !== nonce ||
    (payload.azp && payload.azp !== clientId)
  ) {
    throw new ApiError(400, "Google sign-in could not be verified.");
  }
  if (minimumAuthTime) {
    const authTimeMs = Number(payload.auth_time) * 1000;
    // Allow one minute of clock skew, but only accept an authentication that
    // happened for this short-lived closure transaction rather than a stale
    // Google browser session.
    if (!Number.isSafeInteger(Number(payload.auth_time)) || authTimeMs < minimumAuthTime.getTime() - 60_000) {
      throw new ApiError(400, "Google reauthentication could not be verified.");
    }
  }
  return {
    subject: payload.sub,
    email: payload.email.trim().toLowerCase(),
    displayName: typeof payload.name === "string" && payload.name.trim() ? payload.name.trim().slice(0, 200) : "Google customer",
  };
}

async function resolveGoogleCustomer(identity, config, client) {
  const existingIdentity = await client.accountIdentity.findUnique({
    where: { provider_subject: { provider: GOOGLE_PROVIDER, subject: identity.subject } },
    include: { user: true },
  });
  if (existingIdentity) {
    if (existingIdentity.user.accountType !== "CUSTOMER" || existingIdentity.user.status === "DISABLED") {
      throw new ApiError(401, "Google sign-in could not be completed.");
    }
    await client.user.update({ where: { id: existingIdentity.userId }, data: { lastLoginAt: new Date() } });
    return { userId: existingIdentity.userId, isNewCustomer: false };
  }

  const existingEmail = await client.user.findUnique({ where: { email: identity.email }, select: { id: true } });
  if (existingEmail) {
    throw new ApiError(409, "Sign in with your existing account before linking Google.", { code: "GOOGLE_LINK_REQUIRED" });
  }

  await assertGoogleSubjectAvailable(identity.subject, config, client);

  try {
    const user = await client.user.create({
      data: {
        email: identity.email,
        displayName: identity.displayName,
        passwordHash: null,
        accountType: "CUSTOMER",
        status: "ACTIVE",
        emailVerifiedAt: new Date(),
        lastLoginAt: new Date(),
        profile: { create: {} },
        accountIdentities: { create: { provider: GOOGLE_PROVIDER, subject: identity.subject } },
      },
    });
    return { userId: user.id, isNewCustomer: true };
  } catch (error) {
    if (error?.code !== "P2002") throw error;
    const raceWinner = await client.accountIdentity.findUnique({
      where: { provider_subject: { provider: GOOGLE_PROVIDER, subject: identity.subject } },
      select: { userId: true },
    });
    if (!raceWinner) throw error;
    return { userId: raceWinner.userId, isNewCustomer: false };
  }
}

export async function linkGoogleIdentity({ userId, identity, config, client = prisma }) {
  return client.$transaction(async (tx) => {
    // Acquire the same active-Customer row lock used by account closure.
    const active = await tx.user.updateMany({
      where: { id: userId, accountType: "CUSTOMER", status: "ACTIVE" },
      data: { lastLoginAt: new Date() },
    });
    if (active.count !== 1) throw new ApiError(401, "Google account could not be linked.");

    const existing = await tx.accountIdentity.findUnique({
      where: { provider_subject: { provider: GOOGLE_PROVIDER, subject: identity.subject } },
      select: { userId: true },
    });
    if (existing?.userId === userId) return { linked: false };
    if (existing) throw new ApiError(409, "This Google account is already linked to another customer.");
    await assertGoogleSubjectAvailable(identity.subject, config, tx);

    try {
      await tx.accountIdentity.create({
        data: { userId, provider: GOOGLE_PROVIDER, subject: identity.subject },
      });
      return { linked: true };
    } catch (error) {
      if (error?.code !== "P2002") throw error;
      const raceWinner = await tx.accountIdentity.findUnique({
        where: { provider_subject: { provider: GOOGLE_PROVIDER, subject: identity.subject } },
        select: { userId: true },
      });
      if (raceWinner?.userId === userId) return { linked: false };
      throw new ApiError(409, "This Google account is already linked to another customer.");
    }
  });
}

export function normalizeReturnPath(value) {
  const path = typeof value === "string" ? value.trim() : "";
  if (path === "/" || path === "/account" || path.startsWith("/account/")) return path;
  return "/account";
}

function parsePurpose(value) {
  if (!OAUTH_PURPOSES.has(value)) throw new Error("Google OAuth transaction purpose is invalid");
  return value;
}

function requiredCustomerId(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 300) {
    throw new Error("Google OAuth transaction requires a Customer id");
  }
  return value;
}

function requiredSessionId(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 300) {
    throw new Error("Google OAuth transaction requires a session id");
  }
  return value;
}

function signBrowserTransaction(payload, secret) {
  const encoded = base64Url(Buffer.from(JSON.stringify(payload)));
  const signature = base64Url(createHmac("sha256", secret).update(encoded).digest());
  return `${encoded}.${signature}`;
}

function verifyBrowserTransaction(rawValue, secret) {
  if (typeof rawValue !== "string") return null;
  const [encoded, signature, extra] = rawValue.split(".");
  if (!encoded || !signature || extra) return null;
  const expected = base64Url(createHmac("sha256", secret).update(encoded).digest());
  const provided = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (provided.length !== expectedBuffer.length || !timingSafeEqual(provided, expectedBuffer)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if ([parsed.state, parsed.nonce, parsed.codeVerifier].every((value) => typeof value === "string" && value.length >= 32)) return parsed;
  } catch {}
  return null;
}

function randomToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}

function hashValue(value) {
  return createHash("sha256").update(value).digest("base64url");
}

function base64Url(value) {
  return Buffer.from(value).toString("base64url");
}
