// Pluggable transactional email adapter. EMAIL_PROVIDER selects the
// implementation, mirroring the STORAGE_PROVIDER pattern already used for
// storageProvider.js. Only "log" exists today — a real provider (Resend,
// SendGrid, SES, Postmark, ...) is an explicit open decision (see
// tasks/production-readiness-spec.md §15 item 3) not yet made, so no
// verification/reset email is actually delivered to a real inbox yet.
//
// The "log" adapter prints to stdout directly (never through the pino
// `logger`, which is the structured/production log stream also read by
// monitoring) — this keeps the raw verification/reset link, a bearer
// credential, out of any durable or observability-bound sink. It exists
// purely so a developer can manually exercise the flow locally. Callers
// (recordAuditEvent calls in the account routes) must never pass the raw
// token/link into audit metadata either — see ACC-003's "audited without
// logging token values" requirement.

const provider = (process.env.EMAIL_PROVIDER || "log").trim();

const sentEmailLog = [];
const MAX_SENT_EMAIL_LOG = 50;

async function send({ to, subject, text }) {
  if (provider !== "log") {
    throw new Error(`Unknown EMAIL_PROVIDER "${provider}" — only "log" is implemented today`);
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
