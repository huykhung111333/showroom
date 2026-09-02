import express from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import bcrypt from "bcryptjs";
import { recordAuditEvent } from "../lib/audit.js";
import { createSessionForActiveCustomer } from "../lib/authService.js";
import { CSRF_COOKIE_NAME, buildCsrfCookieOptions, generateCsrfToken } from "../lib/csrf.js";
import {
  GOOGLE_OAUTH_COOKIE_NAME,
  beginGoogleOAuth,
  completeGoogleOAuth,
  linkGoogleIdentity,
} from "../lib/googleOAuthService.js";
import { closeCustomerAccountWithGoogleReauthentication } from "../lib/accountLifecycleService.js";
import { buildSessionCookieOptions, sessionCookieMaxAgeMs } from "../lib/sessionCookie.js";
import { resolveSessionActor, SESSION_COOKIE_NAME } from "../lib/sessionService.js";
import { ApiError } from "../middleware/errors.js";
import { asyncHandler, validateBody } from "../middleware/errors.js";
import { profileCloseSchema } from "../validation/profileSchemas.js";

export function createGoogleOAuthRouter({ config, accountFeatureConfig, client }) {
  const router = express.Router();
  const startLimiter = rateLimit({
    windowMs: 60_000,
    limit: accountFeatureConfig.rateLimits.googleOAuthStartPerMinuteIp,
    keyGenerator: (req) => ipKeyGenerator(req.ip),
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
    handler: (_req, _res, next) => next(new ApiError(429, "Too many Google sign-in attempts")),
  });
  router.get("/google", featureRequired(accountFeatureConfig), startLimiter, rejectSignedIn, async (req, res, next) => {
    try {
      const result = await beginGoogleOAuth({
        returnTo: req.query.returnTo,
        config,
        client,
      });
      res.cookie(GOOGLE_OAUTH_COOKIE_NAME, result.cookieValue, oauthCookieOptions(config));
      res.redirect(302, result.authorizationUrl);
    } catch (error) {
      next(error);
    }
  });

  router.get("/google/callback", featureRequired(accountFeatureConfig), async (req, res) => {
    res.clearCookie(GOOGLE_OAUTH_COOKIE_NAME, oauthCookieOptions(config));
    try {
      if (
        typeof req.query.code !== "string" || req.query.code.length < 1 || req.query.code.length > 10_000 ||
        typeof req.query.state !== "string" || req.query.state.length < 32 || req.query.state.length > 1_000
      ) {
        return res.redirect(302, failureUrl(config));
      }
      const result = await completeGoogleOAuth({
        code: req.query.code,
        state: req.query.state,
        cookieValue: req.cookies?.[GOOGLE_OAUTH_COOKIE_NAME],
        config,
        client,
      });
      if (result.purpose === "LINK") {
        const actor = await resolveCurrentCustomer(req, client);
        if (!actor || actor.userId !== result.userId || actor.sessionId !== result.sessionId) return res.redirect(302, failureUrl(config, "google-link-failed", "/account/security"));
        await linkGoogleIdentity({ userId: actor.userId, identity: result.identity, config, client });
        await recordAuditEvent({
          action: "auth.google_link",
          targetType: "User",
          targetId: actor.userId,
          actor,
          success: true,
          ...requestContext(req),
        }, client);
        return res.redirect(302, successUrl(config, "/account/security", { google: "linked" }));
      }
      if (result.purpose === "CLOSE") {
        const actor = await resolveCurrentCustomer(req, client);
        if (!actor || actor.userId !== result.userId || actor.sessionId !== result.sessionId) return res.redirect(302, failureUrl(config, "google-close-failed", "/account/privacy"));
        await closeCustomerAccountWithGoogleReauthentication(
          actor.userId,
          result.identity.subject,
          requestContext(req),
          client,
          undefined,
          config,
        );
        res.clearCookie(SESSION_COOKIE_NAME, buildSessionCookieOptions());
        res.clearCookie(CSRF_COOKIE_NAME, buildCsrfCookieOptions());
        return res.redirect(302, successUrl(config, "/account", { closed: "google" }));
      }
      if (result.purpose !== "LOGIN") return res.redirect(302, failureUrl(config));
      const maxAgeMs = sessionCookieMaxAgeMs(false);
      const { token } = await createSessionForActiveCustomer(result.userId, {
        maxAgeMs,
        ipAddress: req.ip ?? null,
        userAgent: req.get("user-agent")?.slice(0, 300) ?? null,
      }, client);
      const csrfToken = generateCsrfToken();
      res.cookie(SESSION_COOKIE_NAME, token, buildSessionCookieOptions({ maxAgeMs }));
      res.cookie(CSRF_COOKIE_NAME, csrfToken, buildCsrfCookieOptions({ maxAgeMs }));
      await recordAuditEvent({
        action: "auth.google_login",
        targetType: "User",
        targetId: result.userId,
        actor: { userId: result.userId },
        success: true,
        requestId: req.requestId,
        ipAddress: req.ip ?? null,
        userAgent: req.get("user-agent")?.slice(0, 300) ?? null,
        metadata: { outcome: result.isNewCustomer ? "created_customer" : "existing_customer" },
      }, client);
      return res.redirect(302, successUrl(config, result.returnPath));
    } catch (error) {
      const code = error?.details?.code === "GOOGLE_LINK_REQUIRED" ? "google-link-required" : "google-auth-failed";
      return res.redirect(302, failureUrl(config, code));
    }
  });
  return router;
}

export function createGoogleOAuthProfileRouter({ config, accountFeatureConfig, client, csrfMiddleware, requireCustomerMiddleware }) {
  const router = express.Router();
  router.use(featureRequired(accountFeatureConfig));
  router.use((req, res, next) => accountFeatureConfig.features.accountProfileEnabled
    ? next()
    : next(new ApiError(404, "Route not found")));
  router.use(csrfMiddleware, requireCustomerMiddleware);

  const linkLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: accountFeatureConfig.rateLimits.profilePasswordPerHourUser,
    keyGenerator: (req) => req.actor.userId,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
    handler: (_req, _res, next) => next(new ApiError(429, "Too many Google linking attempts")),
  });

  router.post("/link", linkLimiter, validateBody(profileCloseSchema), asyncHandler(async (req, res) => {
    const user = await client.user.findUnique({
      where: { id: req.actor.userId },
      select: { passwordHash: true, accountType: true, status: true },
    });
    if (!user || user.accountType !== "CUSTOMER" || user.status === "DISABLED" || !user.passwordHash || !(await bcrypt.compare(req.validatedBody.currentPassword, user.passwordHash))) {
      throw new ApiError(401, "Current password is incorrect");
    }
    const result = await beginGoogleOAuth({
      purpose: "LINK",
      userId: req.actor.userId,
      sessionId: req.actor.sessionId,
      returnTo: "/account/security",
      config,
      client,
    });
    res.cookie(GOOGLE_OAUTH_COOKIE_NAME, result.cookieValue, oauthCookieOptions(config));
    res.status(200).json({ authorizationUrl: result.authorizationUrl });
  }));
  router.post("/close", linkLimiter, asyncHandler(async (req, res) => {
    const user = await client.user.findUnique({
      where: { id: req.actor.userId },
      select: { passwordHash: true, accountType: true, status: true },
    });
    if (!user || user.accountType !== "CUSTOMER" || user.status === "DISABLED") {
      throw new ApiError(401, "Unauthorized");
    }
    if (user.passwordHash) {
      throw new ApiError(409, "Use your current password to close this account");
    }
    const result = await beginGoogleOAuth({
      purpose: "CLOSE",
      userId: req.actor.userId,
      sessionId: req.actor.sessionId,
      returnTo: "/account",
      config,
      client,
    });
    res.cookie(GOOGLE_OAUTH_COOKIE_NAME, result.cookieValue, oauthCookieOptions(config));
    res.status(200).json({ authorizationUrl: result.authorizationUrl });
  }));
  return router;
}

function featureRequired(accountFeatureConfig) {
  return (_req, _res, next) => accountFeatureConfig.features.customerGoogleAuthEnabled
    ? next()
    : next(new ApiError(404, "Route not found"));
}

async function rejectSignedIn(req, _res, next) {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (!token) return next();
  const actor = await resolveSessionActor(token);
  return actor ? next(new ApiError(409, "Sign out before starting Google sign-in")) : next();
}

async function resolveCurrentCustomer(req, client) {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (!token) return null;
  const actor = await resolveSessionActor(token, client);
  return actor?.accountType === "CUSTOMER" ? actor : null;
}

function oauthCookieOptions(config) {
  return { httpOnly: true, sameSite: "lax", secure: config.redirectUri.startsWith("https://"), path: "/", maxAge: config.transactionTtlMs };
}

function successUrl(config, returnPath, params = {}) {
  const target = new URL(returnPath, `${config.frontendBaseUrl}/`);
  for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);
  return target.toString();
}

function failureUrl(config, reason = "google-auth-failed", path = "/account/login") {
  const target = new URL(path, `${config.frontendBaseUrl}/`);
  target.searchParams.set("error", reason);
  return target.toString();
}

function requestContext(req) {
  return { requestId: req.requestId, ipAddress: req.ip ?? null, userAgent: req.get("user-agent")?.slice(0, 300) ?? null };
}
