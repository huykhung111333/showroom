import express from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import prisma from "../lib/prisma.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import { requireCustomer } from "../middleware/auth.js";
import {
  customerLoginSchema,
  customerRegisterSchema,
  emailOnlySchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from "../validation/accountSchemas.js";
import { buildCustomerAccountPayload } from "../lib/accountService.js";
import {
  registerCustomerOrNotifyExisting,
  requestPasswordReset,
  resendVerificationEmail,
  resetPasswordWithToken,
  verifyEmailWithToken,
} from "../lib/accountRecoveryService.js";
import {
  IP_FAILURE_THRESHOLD,
  countRecentIpFailures,
  createSession,
  findUserForLogin,
  isLockedOut,
  recordLoginAttempt,
  registerFailedLogin,
  registerSuccessfulLogin,
  verifyPassword,
} from "../lib/authService.js";
import { resolveSessionActor, SESSION_COOKIE_NAME } from "../lib/sessionService.js";
import { buildSessionCookieOptions, sessionCookieMaxAgeMs } from "../lib/sessionCookie.js";
import { CSRF_COOKIE_NAME, buildCsrfCookieOptions, generateCsrfToken } from "../lib/csrf.js";

export function createAccountAuthRouter(config) {
  const router = express.Router();
  const registrationIpLimiter = createAbuseLimiter({
    windowMs: 60 * 60 * 1000,
    limit: config.rateLimits.customerRegistrationPerHourIp,
    keyGenerator: (req) => ipKeyGenerator(req.ip),
    message: "Too many registration attempts",
  });
  const registrationEmailLimiter = createAbuseLimiter({
    windowMs: 60 * 60 * 1000,
    limit: config.rateLimits.customerRegistrationPerHourEmail,
    keyGenerator: (req) => `email:${req.validatedBody.email}`,
    message: "Too many registration attempts",
  });
  const resendVerificationLimiter = createAbuseLimiter({
    windowMs: 60 * 60 * 1000,
    limit: config.rateLimits.emailVerificationResendPerHourEmail,
    keyGenerator: (req) => `email:${req.validatedBody.email}`,
    message: "Too many verification requests",
  });
  const forgotPasswordIpLimiter = createAbuseLimiter({
    windowMs: 60 * 60 * 1000,
    limit: config.rateLimits.passwordResetRequestPerHourIp,
    keyGenerator: (req) => ipKeyGenerator(req.ip),
    message: "Too many password reset requests",
  });
  const forgotPasswordEmailLimiter = createAbuseLimiter({
    windowMs: 60 * 60 * 1000,
    limit: config.rateLimits.passwordResetRequestPerHourEmail,
    keyGenerator: (req) => `email:${req.validatedBody.email}`,
    message: "Too many password reset requests",
  });

  // ACC-002: registration always responds with the same generic, non-201
  // message whether the email was new or already registered — it never
  // mints a session here, since doing so on the "already exists" branch
  // would log the requester into an account they don't own, and doing so
  // only on the "new" branch would itself leak which branch ran via the
  // presence/absence of a Set-Cookie header. The client signs in separately
  // (login is not gated on verification).
  router.post(
    "/register",
    featureRequired(config, "customerRegistrationEnabled"),
    validateBody(customerRegisterSchema),
    rejectSignedIn,
    registrationIpLimiter,
    registrationEmailLimiter,
    asyncHandler(async (req, res) => {
      await registerCustomerOrNotifyExisting(req.validatedBody, requestContext(req));
      res.status(202).json({
        message: "If this email can be used, check your inbox to finish creating your account.",
      });
    }),
  );

  // Token possession-based (not email-probing based), so a distinct
  // invalid/expired response here does not leak account existence.
  router.post(
    "/verify-email",
    featureRequired(config, "customerRegistrationEnabled"),
    validateBody(verifyEmailSchema),
    asyncHandler(async (req, res) => {
      const verified = await verifyEmailWithToken(req.validatedBody.token, requestContext(req));
      if (!verified) throw new ApiError(400, "This verification link is invalid or has expired.");
      res.status(200).json({ message: "Email verified." });
    }),
  );

  // ACC-002: email-probing based, so the response must stay generic
  // regardless of whether the email exists or is already verified.
  router.post(
    "/resend-verification",
    featureRequired(config, "customerRegistrationEnabled"),
    validateBody(emailOnlySchema),
    resendVerificationLimiter,
    asyncHandler(async (req, res) => {
      await resendVerificationEmail(req.validatedBody.email, requestContext(req));
      res.status(202).json({ message: "If this email needs verification, check your inbox." });
    }),
  );

  // ACC-003: email-probing based, so the response must stay generic
  // regardless of whether the email has an account.
  router.post(
    "/forgot-password",
    featureRequired(config, "customerRegistrationEnabled"),
    validateBody(emailOnlySchema),
    forgotPasswordIpLimiter,
    forgotPasswordEmailLimiter,
    asyncHandler(async (req, res) => {
      await requestPasswordReset(req.validatedBody.email, requestContext(req));
      res.status(202).json({ message: "If this email has an account, check your inbox for a reset link." });
    }),
  );

  // Token possession-based, so a distinct invalid/expired response is safe.
  router.post(
    "/reset-password",
    featureRequired(config, "customerRegistrationEnabled"),
    validateBody(resetPasswordSchema),
    asyncHandler(async (req, res) => {
      const reset = await resetPasswordWithToken(
        req.validatedBody.token,
        req.validatedBody.newPassword,
        requestContext(req),
      );
      if (!reset) throw new ApiError(400, "This reset link is invalid or has expired.");
      // resetPasswordWithToken already revoked every session server-side;
      // clear this browser's session/CSRF cookies too. Without this, a
      // stale CSRF cookie from the now-revoked session lingers and makes
      // the very next login attempt in the same browser fail with a
      // spurious 403 "Invalid or missing CSRF token" (double-submit CSRF
      // compares the cookie against a header the client has no reason to
      // send after a fresh, unauthenticated page load).
      res.clearCookie(SESSION_COOKIE_NAME, buildSessionCookieOptions());
      res.clearCookie(CSRF_COOKIE_NAME, buildCsrfCookieOptions());
      res.status(200).json({ message: "Password updated. Please sign in again." });
    }),
  );

  router.post(
    "/login",
    validateBody(customerLoginSchema),
    rejectSignedIn,
    asyncHandler(async (req, res) => {
      const { email, password, rememberMe = false } = req.validatedBody;
      const ipAddress = req.ip ?? null;
      const userAgent = req.get("user-agent")?.slice(0, 300) ?? null;
      if ((await countRecentIpFailures(ipAddress)) >= IP_FAILURE_THRESHOLD) {
        throw new ApiError(429, "Too many attempts. Please try again later.");
      }
      const user = await findUserForLogin(email);
      if (user?.accountType === "CUSTOMER" && isLockedOut(user)) {
        throw new ApiError(423, "Account temporarily locked. Please try again later.");
      }
      const passwordOk = await verifyPassword(password, user?.accountType === "CUSTOMER" ? user : null);
      if (!user || user.accountType !== "CUSTOMER" || !passwordOk || user.status === "DISABLED") {
        if (user?.accountType === "CUSTOMER" && user.status !== "DISABLED" && user.passwordHash) await registerFailedLogin(user);
        await recordLoginAttempt({
          userId: user?.accountType === "CUSTOMER" ? user.id : null,
          emailOrUsername: email,
          ipAddress,
          userAgent,
          success: false,
          failureReason: "invalid-customer-credentials",
        });
        throw new ApiError(401, "Invalid credentials");
      }
      await registerSuccessfulLogin(user);
      const maxAgeMs = sessionCookieMaxAgeMs(rememberMe);
      const { token } = await createSession(user.id, { maxAgeMs, ipAddress, userAgent });
      issueAuthCookies(res, token, maxAgeMs);
      const csrfToken = generateCsrfToken();
      res.cookie(CSRF_COOKIE_NAME, csrfToken, buildCsrfCookieOptions({ maxAgeMs }));
      await recordLoginAttempt({ userId: user.id, emailOrUsername: email, ipAddress, userAgent, success: true });
      res.json({ ...(await buildCustomerAccountPayload(user.id)), csrfToken });
    }),
  );

  router.post("/logout", requireCustomer, asyncHandler(async (req, res) => {
    await prisma.session.updateMany({ where: { id: req.actor.sessionId, userId: req.actor.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    res.clearCookie(SESSION_COOKIE_NAME, buildSessionCookieOptions());
    res.clearCookie(CSRF_COOKIE_NAME, buildCsrfCookieOptions());
    res.status(204).end();
  }));

  router.get("/me", requireCustomer, asyncHandler(async (req, res) => {
    const payload = await buildCustomerAccountPayload(req.actor.userId);
    if (!payload) throw new ApiError(401, "Unauthorized");
    const csrfToken = generateCsrfToken();
    res.cookie(CSRF_COOKIE_NAME, csrfToken, buildCsrfCookieOptions({ maxAgeMs: sessionCookieMaxAgeMs(false) }));
    res.json({ ...payload, csrfToken });
  }));
  return router;
}

function featureRequired(config, key) {
  return (req, res, next) => config.features[key] ? next() : next(new ApiError(404, "Route not found"));
}

async function rejectSignedIn(req, res, next) {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (!token) return next();
  const actor = await resolveSessionActor(token);
  if (!actor) return next();
  return next(new ApiError(actor.accountType === "STAFF" ? 403 : 409, actor.accountType === "STAFF" ? "Forbidden" : "Already signed in"));
}

function issueAuthCookies(res, token, maxAgeMs) {
  res.cookie(SESSION_COOKIE_NAME, token, buildSessionCookieOptions({ maxAgeMs }));
}

function requestContext(req) {
  return {
    requestId: req.requestId,
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent")?.slice(0, 300) ?? null,
  };
}

function createAbuseLimiter({ message, ...options }) {
  return rateLimit({
    ...options,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
    handler: (req, res, next) => next(new ApiError(429, message)),
  });
}
