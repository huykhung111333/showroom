import bcrypt from "bcryptjs";
import prisma from "./prisma.js";
import { consumeAccountToken, issueAccountToken } from "./accountTokenService.js";
import { sendAccountAlreadyExistsNotice, sendPasswordResetEmail, sendVerificationEmail } from "./emailService.js";
import { recordAuditEvent } from "./audit.js";
import { captureBackgroundException } from "./monitoring.js";
import { normalizeReturnPath } from "./returnPath.js";

/**
 * A broken email provider (rate limit, unverified sending domain, network
 * failure, ...) must never fail the account action itself — ACC-002/003
 * already require these flows to respond identically regardless of the
 * email's fate, and the "log" adapter's trivial always-succeeds behavior
 * had been masking the fact that nothing here actually tolerated a real
 * provider throwing. Reported to Sentry so a systemically broken delivery
 * path (e.g. "resend" without a verified domain) is still observable.
 */
async function sendEmailBestEffort(sendEmail, tag) {
  try {
    await sendEmail();
  } catch (error) {
    captureBackgroundException(error, { email_action: tag });
  }
}

const EMAIL_VERIFICATION_TOKEN_TTL_MS = parsePositiveInteger(process.env.EMAIL_VERIFICATION_TOKEN_TTL_MS, 24 * 60 * 60 * 1000);
const PASSWORD_RESET_TOKEN_TTL_MS = parsePositiveInteger(process.env.PASSWORD_RESET_TOKEN_TTL_MS, 30 * 60 * 1000);
const FRONTEND_BASE_URL = (process.env.FRONTEND_BASE_URL || "http://localhost:5173").replace(/\/+$/, "");

function parsePositiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function buildVerifyEmailUrl(token, returnTo) {
  return buildAccountTokenUrl("verify-email", token, returnTo);
}

function buildResetPasswordUrl(token, returnTo) {
  return buildAccountTokenUrl("reset-password", token, returnTo);
}

function buildAccountTokenUrl(route, token, returnTo) {
  const url = new URL(`${FRONTEND_BASE_URL}/account/${route}`);
  url.searchParams.set("token", token);
  const normalizedReturnTo = normalizeReturnPath(returnTo);
  if (normalizedReturnTo !== "/account") url.searchParams.set("returnTo", normalizedReturnTo);
  return url.toString();
}

/**
 * Registers a CUSTOMER account, or — if the email is already registered —
 * notifies the existing owner instead of creating a duplicate. ACC-002:
 * callers must respond with the same generic message either way and must
 * never mint a session directly from this call (that would either log the
 * requester into someone else's existing account, or the absence of a
 * session on the "already exists" path would itself leak which case ran).
 */
export async function registerCustomerOrNotifyExisting({ email, password, displayName, returnTo }, context, client = prisma) {
  const normalizedEmail = email.trim().toLowerCase();
  const existing = await client.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } });

  if (existing) {
    // Equalizes cost with the create path below so response timing is not a
    // side channel for email enumeration.
    bcrypt.hashSync(password, 12);
    await sendEmailBestEffort(() => sendAccountAlreadyExistsNotice({ to: normalizedEmail }), "account_already_exists_notice");
    await recordAuditEvent({
      action: "auth.register",
      targetType: "User",
      targetId: existing.id,
      actor: normalizedEmail,
      success: false,
      requestId: context.requestId,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      metadata: { outcome: "email_already_registered" },
    });
    return { created: false };
  }

  const user = await client.user.create({
    data: {
      email: normalizedEmail,
      displayName: displayName.trim(),
      passwordHash: bcrypt.hashSync(password, 12),
      accountType: "CUSTOMER",
      status: "ACTIVE",
      profile: { create: {} },
    },
  });
  const token = await issueAccountToken(user.id, "EMAIL_VERIFICATION", EMAIL_VERIFICATION_TOKEN_TTL_MS, client);
  await sendEmailBestEffort(() => sendVerificationEmail({ to: normalizedEmail, verifyUrl: buildVerifyEmailUrl(token, returnTo) }), "verification_on_register");
  await recordAuditEvent({
    action: "auth.register",
    targetType: "User",
    targetId: user.id,
    actor: { userId: user.id, email: user.email },
    success: true,
    requestId: context.requestId,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: { outcome: "created" },
  });
  return { created: true, user };
}

/** Returns true iff the token was valid and unexpired; false is always generic. */
export async function verifyEmailWithToken(rawToken, context, client = prisma) {
  const userId = await consumeAccountToken(rawToken, "EMAIL_VERIFICATION", client);
  if (!userId) {
    await recordAuditEvent({
      action: "auth.verify_email",
      targetType: "User",
      targetId: null,
      actor: "unknown",
      success: false,
      requestId: context.requestId,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });
    return false;
  }
  await client.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
  await recordAuditEvent({
    action: "auth.verify_email",
    targetType: "User",
    targetId: userId,
    actor: { userId },
    success: true,
    requestId: context.requestId,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });
  return true;
}

/** Always audited; the HTTP layer must respond identically regardless of eligibility (ACC-002). */
export async function resendVerificationEmail({ email, returnTo }, context, client = prisma) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await client.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true, accountType: true, emailVerifiedAt: true },
  });
  const eligible = Boolean(user) && user.accountType === "CUSTOMER" && !user.emailVerifiedAt;
  if (eligible) {
    const token = await issueAccountToken(user.id, "EMAIL_VERIFICATION", EMAIL_VERIFICATION_TOKEN_TTL_MS, client);
    await sendEmailBestEffort(() => sendVerificationEmail({ to: normalizedEmail, verifyUrl: buildVerifyEmailUrl(token, returnTo) }), "verification_on_resend");
  }
  await recordAuditEvent({
    action: "auth.resend_verification",
    targetType: "User",
    targetId: user?.id ?? null,
    actor: normalizedEmail,
    success: eligible,
    requestId: context.requestId,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });
}

/** Always audited; the HTTP layer must respond identically regardless of eligibility (ACC-003). */
export async function requestPasswordReset({ email, returnTo }, context, client = prisma) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await client.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true, accountType: true, status: true, passwordHash: true },
  });
  const eligible = Boolean(user) && user.accountType === "CUSTOMER" && user.status !== "DISABLED" && Boolean(user.passwordHash);
  if (eligible) {
    const token = await issueAccountToken(user.id, "PASSWORD_RESET", PASSWORD_RESET_TOKEN_TTL_MS, client);
    await sendEmailBestEffort(() => sendPasswordResetEmail({ to: normalizedEmail, resetUrl: buildResetPasswordUrl(token, returnTo) }), "password_reset");
  }
  await recordAuditEvent({
    action: "auth.request_password_reset",
    targetType: "User",
    targetId: user?.id ?? null,
    actor: normalizedEmail,
    success: eligible,
    requestId: context.requestId,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });
}

/** Successful reset revokes every existing session (ACC-003) — the caller isn't authenticated here. */
export async function resetPasswordWithToken(rawToken, newPassword, context, client = prisma) {
  const userId = await consumeAccountToken(rawToken, "PASSWORD_RESET", client);
  if (!userId) {
    await recordAuditEvent({
      action: "auth.reset_password",
      targetType: "User",
      targetId: null,
      actor: "unknown",
      success: false,
      requestId: context.requestId,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });
    return false;
  }
  const passwordHash = bcrypt.hashSync(newPassword, 12);
  await client.$transaction([
    client.user.update({ where: { id: userId }, data: { passwordHash } }),
    client.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);
  await recordAuditEvent({
    action: "auth.reset_password",
    targetType: "User",
    targetId: userId,
    actor: { userId },
    success: true,
    requestId: context.requestId,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });
  return true;
}
