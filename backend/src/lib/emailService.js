// Pluggable transactional email adapter. EMAIL_PROVIDER selects the
// implementation, mirroring the STORAGE_PROVIDER pattern already used for
// storageProvider.js. "log" (dev/test) and "resend" are implemented today —
// see tasks/production-readiness-spec.md §15 item 3 for the original open
// decision this closed.
//
// The "log" adapter prints to stdout directly (never through the pino
// `logger`, which is the structured/production log stream also read by
// monitoring) — this keeps the raw verification/reset link, a bearer
// credential, out of any durable or observability-bound sink. It exists
// purely so a developer can manually exercise the flow locally. Callers
// (recordAuditEvent calls in the account routes) must never pass the raw
// token/link into audit metadata either — see ACC-003's "audited without
// logging token values" requirement.
//
// The "resend" adapter (RESEND_API_KEY, optional RESEND_FROM_EMAIL) is a
// direct fetch to Resend's HTTP API — no SDK dependency, matching this
// codebase's existing minimal-dependency style. Known limitation: without a
// verified sending domain in Resend, RESEND_FROM_EMAIL defaults to the
// shared `onboarding@resend.dev` sandbox address, which Resend restricts to
// delivering only to the Resend account's own verified email — arbitrary
// real customers will not receive verification/reset emails until a real
// domain is verified. Login/registration itself is not blocked by this
// (accountRecoveryService.js's emailVerifiedAt is advisory, not a login
// gate), but "forgot password" is a real dead end for anyone but the
// account owner until a verified domain replaces the sandbox one.

const provider = (process.env.EMAIL_PROVIDER || "log").trim();
const RESEND_API_URL = "https://api.resend.com/emails";

const sentEmailLog = [];
const MAX_SENT_EMAIL_LOG = 50;

async function send({ to, subject, text }) {
  if (provider === "resend") {
    return sendViaResend({ to, subject, text });
  }
  if (provider !== "log") {
    throw new Error(`Unknown EMAIL_PROVIDER "${provider}" — only "log" and "resend" are implemented today`);
  }
  const record = { to, subject, text, sentAt: new Date().toISOString() };
  sentEmailLog.push(record);
  if (sentEmailLog.length > MAX_SENT_EMAIL_LOG) sentEmailLog.shift();
  if (process.env.NODE_ENV !== "test") {
    process.stdout.write(
      `\n[emailService:log-adapter] DEV ONLY — no real email provider configured (EMAIL_PROVIDER=log).\n` +
        `  to: ${to}\n  subject: ${subject}\n  ${text}\n\n`,
    );
  }
}

async function sendViaResend({ to, subject, text }) {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) throw new Error("RESEND_API_KEY is required when EMAIL_PROVIDER=resend");
  const from = process.env.RESEND_FROM_EMAIL?.trim() || "onboarding@resend.dev";

  const response = await fetch(RESEND_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, to: [to], subject, text }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    // Never let a raw API key or the recipient's actual reset/verify link
    // leak into a thrown error message that a caller might log upstream —
    // Resend's error bodies describe the request, not the secret itself,
    // but truncate defensively anyway.
    throw new Error(`Resend API request failed (${response.status}): ${body.slice(0, 300)}`);
  }
}

export async function sendVerificationEmail({ to, verifyUrl }) {
  await send({
    to,
    subject: "Verify your email",
    text: `Confirm your email by opening this link (expires soon): ${verifyUrl}`,
  });
}

export async function sendAccountAlreadyExistsNotice({ to }) {
  await send({
    to,
    subject: "Someone tried to register with your email",
    text: "An attempt was made to create a new account using this email address, which already has one. If this was you, use \"Forgot password\" to sign in. If it wasn't you, no action is needed.",
  });
}

export async function sendPasswordResetEmail({ to, resetUrl }) {
  await send({
    to,
    subject: "Reset your password",
    text: `Reset your password by opening this link (expires soon): ${resetUrl}`,
  });
}

/** Test-only: inspect emails the log adapter has captured in-process. */
export function getSentEmailLogForTests() {
  return [...sentEmailLog];
}

/** Test-only: clear captured emails between test cases. */
export function clearSentEmailLogForTests() {
  sentEmailLog.length = 0;
}
