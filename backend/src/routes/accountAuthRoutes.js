import express from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import prisma from "../lib/prisma.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import { requireCustomer } from "../middleware/auth.js";
import { customerLoginSchema, customerRegisterSchema } from "../validation/accountSchemas.js";
import { buildCustomerAccountPayload, registerCustomer } from "../lib/accountService.js";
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
  const registrationIpLimiter = createRegistrationLimiter({
    windowMs: 60 * 60 * 1000,
    limit: config.rateLimits.customerRegistrationPerHourIp,
    keyGenerator: (req) => ipKeyGenerator(req.ip),
  });
  const registrationEmailLimiter = createRegistrationLimiter({
    windowMs: 60 * 60 * 1000,
    limit: config.rateLimits.customerRegistrationPerHourEmail,
    keyGenerator: (req) => `email:${req.validatedBody.email}`,
  });

  router.post(
    "/register",
    featureRequired(config, "customerRegistrationEnabled"),
    validateBody(customerRegisterSchema),
    rejectSignedIn,
    registrationIpLimiter,
    registrationEmailLimiter,
    asyncHandler(async (req, res) => {
      const user = await registerCustomer(req.validatedBody);
      const maxAgeMs = sessionCookieMaxAgeMs(false);
      const { token } = await createSession(user.id, {
        maxAgeMs,
        ipAddress: req.ip ?? null,
        userAgent: req.get("user-agent")?.slice(0, 300) ?? null,
      });
      issueAuthCookies(res, token, maxAgeMs);
      const csrfToken = generateCsrfToken();
      res.cookie(CSRF_COOKIE_NAME, csrfToken, buildCsrfCookieOptions({ maxAgeMs }));
      res.status(201).json({ ...(await buildCustomerAccountPayload(user.id)), csrfToken });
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
        if (user?.accountType === "CUSTOMER" && user.status !== "DISABLED") await registerFailedLogin(user);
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

function createRegistrationLimiter(options) {
  return rateLimit({
    ...options,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
    handler: (req, res, next) => next(new ApiError(429, "Too many registration attempts")),
  });
}
