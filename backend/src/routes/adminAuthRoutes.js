import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import prisma from "../lib/prisma.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { recordAuditEvent } from "../lib/audit.js";
import { SESSION_COOKIE_NAME } from "../lib/sessionService.js";
import { buildSessionCookieOptions, sessionCookieMaxAgeMs } from "../lib/sessionCookie.js";
import { CSRF_COOKIE_NAME, buildCsrfCookieOptions, generateCsrfToken } from "../lib/csrf.js";
import {
  buildMePayload,
  countRecentIpFailures,
  createSession,
  findUserForLogin,
  IP_FAILURE_THRESHOLD,
  isLockedOut,
  recordLoginAttempt,
  registerFailedLogin,
  registerSuccessfulLogin,
  verifyPassword,
} from "../lib/authService.js";

const router = express.Router();

const loginSchema = z
  .object({
    emailOrUsername: z.string().trim().min(1),
    password: z.string().min(1),
    rememberMe: z.boolean().optional(),
  })
  .strict();

// Session login: verify credentials, apply lockout/throttle, set an httpOnly
// session cookie, and return the sanitized /me payload (never a token).
router.post(
  "/login",
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const { emailOrUsername, password, rememberMe = false } = req.validatedBody;
    const ipAddress = req.ip ?? null;
    const userAgent = req.get("user-agent")?.slice(0, 300) ?? null;

    if ((await countRecentIpFailures(ipAddress)) >= IP_FAILURE_THRESHOLD) {
      await recordLoginAttempt({ emailOrUsername, ipAddress, userAgent, success: false, failureReason: "ip-throttled" });
      throw new ApiError(429, "Too many attempts. Please try again later.");
    }

    const user = await findUserForLogin(emailOrUsername);

    if (user && isLockedOut(user)) {
      await recordLoginAttempt({
        userId: user.id,
        emailOrUsername,
        organizationId: user.memberships[0]?.organizationId ?? null,
        ipAddress,
        userAgent,
        success: false,
        failureReason: "locked",
      });
      throw new ApiError(423, "Account temporarily locked. Please try again later.");
    }

    const passwordOk = await verifyPassword(password, user);
    const disabled = user?.status === "DISABLED";

    if (!user || !passwordOk || disabled) {
      // Only count password failures against the lockout; disabled/unknown do not.
      if (user && !disabled) await registerFailedLogin(user);
      await recordLoginAttempt({
        userId: user?.id ?? null,
        emailOrUsername,
        organizationId: user?.memberships[0]?.organizationId ?? null,
        ipAddress,
        userAgent,
        success: false,
        failureReason: !user ? "unknown-user" : disabled ? "disabled" : "bad-password",
      });
      await recordAuditEvent({
        action: "auth.login",
        targetType: "User",
        targetId: user?.id ?? null,
        actor: user?.email ?? emailOrUsername,
        success: false,
        requestId: req.requestId,
      });
      throw new ApiError(401, "Invalid credentials");
    }

    await registerSuccessfulLogin(user);
    const maxAgeMs = sessionCookieMaxAgeMs(rememberMe);
    const { token } = await createSession(user.id, { maxAgeMs, ipAddress, userAgent });
    res.cookie(SESSION_COOKIE_NAME, token, buildSessionCookieOptions({ maxAgeMs }));
    const csrfToken = generateCsrfToken();
    res.cookie(CSRF_COOKIE_NAME, csrfToken, buildCsrfCookieOptions({ maxAgeMs }));

    await recordLoginAttempt({
      userId: user.id,
      emailOrUsername,
      organizationId: user.memberships[0]?.organizationId ?? null,
      ipAddress,
      userAgent,
      success: true,
    });
    await recordAuditEvent({
      action: "auth.login",
      targetType: "User",
      targetId: user.id,
      actor: user.email,
      success: true,
      requestId: req.requestId,
    });

    // Deliver the CSRF token in the body too, so a cross-site SPA (which cannot
    // read the backend's cookie) can echo it in X-CSRF-Token.
    res.status(200).json({ ...(await buildMePayload(user.id)), csrfToken });
  }),
);

// Revoke the current session and clear the cookie.
router.post(
  "/logout",
  requireAdminApiKeyForAllMethods,
  asyncHandler(async (req, res) => {
    const sessionId = req.actor?.sessionId;
    if (sessionId) {
      await prisma.session
        .update({ where: { id: sessionId }, data: { revokedAt: new Date() } })
        .catch(() => {});
    }
    res.clearCookie(SESSION_COOKIE_NAME, buildSessionCookieOptions());
    res.status(200).json({ success: true });
  }),
);

// Revoke every active session for the current user (all devices).
router.post(
  "/logout-all",
  requireAdminApiKeyForAllMethods,
  asyncHandler(async (req, res) => {
    if (!req.actor?.userId) throw new ApiError(401, "Unauthorized");
    await prisma.session.updateMany({
      where: { userId: req.actor.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    res.clearCookie(SESSION_COOKIE_NAME, buildSessionCookieOptions());
    res.status(200).json({ success: true });
  }),
);

// Source of truth for the authenticated user's identity, roles, and permissions.
router.get(
  "/me",
  requireAdminApiKeyForAllMethods,
  asyncHandler(async (req, res) => {
    if (!req.actor?.userId) throw new ApiError(401, "Unauthorized");
    const me = await buildMePayload(req.actor.userId);
    if (!me) throw new ApiError(401, "Unauthorized");
    // Re-arm the CSRF token (cookie + body) so a page refresh can mutate.
    const csrfToken = generateCsrfToken();
    res.cookie(CSRF_COOKIE_NAME, csrfToken, buildCsrfCookieOptions({ maxAgeMs: sessionCookieMaxAgeMs(false) }));
    res.status(200).json({ ...me, csrfToken });
  }),
);

// Legacy env-admin login returning a JWT Bearer token. Kept alongside session
// login for one deploy cycle (dual-auth); removed in Phase 6.
router.post(
  "/",
  asyncHandler(async (req, res) => {
    const { username, password } = req.body ?? {};

    if (!username || !password) {
      throw new ApiError(400, "username and password are required");
    }

    const expectedUsername = process.env.ADMIN_USERNAME;
    const passwordHash = process.env.ADMIN_PASSWORD_HASH;
    const jwtSecret = process.env.JWT_SECRET;

    if (!expectedUsername || !passwordHash || !jwtSecret) {
      throw new ApiError(500, "Admin credentials are not configured");
    }

    const usernameMatch = username === expectedUsername;
    const passwordMatch = await bcrypt.compare(password, passwordHash);

    if (!usernameMatch || !passwordMatch) {
      throw new ApiError(401, "Invalid credentials");
    }

    const token = jwt.sign({ username, role: "admin" }, jwtSecret, { expiresIn: "24h" });

    res.json({ token, expiresIn: 86400 });
  }),
);

export default router;
