import express from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import prisma from "../lib/prisma.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { recordAuditEvent } from "../lib/audit.js";
import { SESSION_COOKIE_NAME } from "../lib/sessionService.js";
import { buildSessionCookieOptions, sessionCookieMaxAgeMs } from "../lib/sessionCookie.js";
import { CSRF_COOKIE_NAME, buildCsrfCookieOptions, generateCsrfToken } from "../lib/csrf.js";
import { passwordSchema } from "../validation/authSchemas.js";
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

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: passwordSchema,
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
    const wrongAccountType = user?.accountType !== "STAFF";

    if (!user || !passwordOk || disabled || wrongAccountType) {
      // Only count password failures against the lockout; disabled/unknown do not.
      if (user && !disabled) await registerFailedLogin(user);
      await recordLoginAttempt({
        userId: user?.id ?? null,
        emailOrUsername,
        organizationId: user?.memberships[0]?.organizationId ?? null,
        ipAddress,
        userAgent,
        success: false,
        failureReason: !user ? "unknown-user" : disabled ? "disabled" : wrongAccountType ? "wrong-account-type" : "bad-password",
      });
      await recordAuditEvent({
        action: "auth.login",
        targetType: "User",
        targetId: user?.id ?? null,
        actor: user ? auditActorFromUser(user) : emailOrUsername,
        success: false,
        requestId: req.requestId,
        ipAddress,
        userAgent,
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
      actor: auditActorFromUser(user),
      success: true,
      requestId: req.requestId,
      ipAddress,
      userAgent,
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
    res.clearCookie(CSRF_COOKIE_NAME, buildCsrfCookieOptions());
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
    res.clearCookie(CSRF_COOKIE_NAME, buildCsrfCookieOptions());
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

// Self-service password change. Reachable even while status is
// PENDING_PASSWORD_CHANGE (see middleware/auth.js), since it's the only way
// out of that gate for a user created with a temporary password.
router.post(
  "/change-password",
  requireAdminApiKeyForAllMethods,
  validateBody(changePasswordSchema),
  asyncHandler(async (req, res) => {
    if (!req.actor?.userId) throw new ApiError(401, "Unauthorized");
    const { currentPassword, newPassword } = req.validatedBody;

    const user = await prisma.user.findUnique({ where: { id: req.actor.userId } });
    if (!user || !(await verifyPassword(currentPassword, user))) {
      throw new ApiError(401, "Current password is incorrect");
    }

    const passwordHash = bcrypt.hashSync(newPassword, 10);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          status: user.status === "PENDING_PASSWORD_CHANGE" ? "ACTIVE" : user.status,
        },
      }),
      // A changed password invalidates every other session; the current one
      // (the one making this request) is left alone so the user isn't logged out.
      prisma.session.updateMany({
        where: { userId: user.id, revokedAt: null, id: { not: req.actor.sessionId ?? undefined } },
        data: { revokedAt: new Date() },
      }),
    ]);

    await recordAuditEvent({
      action: "auth.change_password",
      targetType: "User",
      targetId: user.id,
      actor: req.actor,
      success: true,
      requestId: req.requestId,
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent")?.slice(0, 300) ?? null,
    });

    const csrfToken = generateCsrfToken();
    res.cookie(CSRF_COOKIE_NAME, csrfToken, buildCsrfCookieOptions({ maxAgeMs: sessionCookieMaxAgeMs(false) }));
    res.status(200).json({ ...(await buildMePayload(user.id)), csrfToken });
  }),
);

export default router;

function auditActorFromUser(user) {
  const membership = user.memberships?.[0] ?? null;
  return {
    userId: user.id,
    email: user.email,
    systemRoles: user.systemRoles?.map((assignment) => assignment.role) ?? [],
    organizationId: membership?.organizationId ?? null,
    organizationRole: membership?.role ?? null,
  };
}
