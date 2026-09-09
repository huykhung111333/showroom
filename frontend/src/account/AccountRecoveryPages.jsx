import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../components/ui/Button";
import { validateEmailOnlyForm, validateNewPasswordForm } from "./accountAuth.js";
import { normalizeReturnTo, withReturnTo } from "./returnPath.js";

function useTokenFromLocation() {
  const [token] = useState(() => new URLSearchParams(window.location.search).get("token"));
  return token;
}

export function VerifyEmailPage({ api, returnTo = "/account" }) {
  const { t } = useTranslation("account");
  const token = useTokenFromLocation();
  const [status, setStatus] = useState(token ? "verifying" : "missing-token");
  const [resend, setResend] = useState({ email: "", submitting: false, sent: false, error: null });
  // Verification tokens are single-use (ACC-002); a ref (not just the
  // effect's cleanup flag) is required to survive React StrictMode's dev-only
  // double-invoke of effects, otherwise the second call always fails — the
  // first call already consumed the token — and clobbers a real success.
  const startedRef = useRef(false);

  useEffect(() => {
    if (!token || startedRef.current) return;
    startedRef.current = true;
    api.verifyEmail(token)
      .then(() => setStatus("success"))
      .catch(() => setStatus("invalid"));
  }, [api, token]);

  async function handleResend(event) {
    event.preventDefault();
    const errors = validateEmailOnlyForm(resend);
    if (errors.email) return;
    setResend((current) => ({ ...current, submitting: true, error: null }));
    try {
      await api.resendVerification(resend.email.trim().toLowerCase(), returnTo);
      setResend((current) => ({ ...current, submitting: false, sent: true }));
    } catch {
      setResend((current) => ({ ...current, submitting: false, error: "generic" }));
    }
  }

  return (
    <section className="account-auth-card" aria-labelledby="account-verify-email-title">
      <header>
        <p className="account-eyebrow">{t("verifyEmail.eyebrow")}</p>
        <h1 id="account-verify-email-title">{t("verifyEmail.title")}</h1>
      </header>

      {status === "verifying" && <p role="status">{t("verifyEmail.verifying")}</p>}
      {status === "success" && (
        <>
          <p role="status">{t("verifyEmail.success")}</p>
          <a className="ui-button ui-button--primary ui-button--lg" href={withReturnTo("/account/login", returnTo)}>{t("verifyEmail.loginLink")}</a>
        </>
      )}
      {(status === "invalid" || status === "missing-token") && (
        <>
          <p className="account-form-error" role="alert">
            {t(status === "missing-token" ? "verifyEmail.missingToken" : "verifyEmail.invalid")}
          </p>
          <form onSubmit={handleResend}>
            <p>{t("verifyEmail.resendPrompt")}</p>
            <label className="account-field" htmlFor="account-verify-resend-email">
              <span>{t("verifyEmail.resendEmailLabel")}</span>
              <input
                id="account-verify-resend-email"
                name="email"
                type="email"
                autoComplete="email"
                value={resend.email}
                onChange={(event) => setResend((current) => ({ ...current, email: event.target.value, sent: false }))}
              />
            </label>
            {resend.error && <p className="account-form-error" role="alert">{t("errors.generic")}</p>}
            {resend.sent && <p className="account-save-success" role="status">{t("verifyEmail.resendSent")}</p>}
            <Button className="account-submit" disabled={resend.submitting} type="submit" variant="primary">
              {t(resend.submitting ? "verifyEmail.resendSubmitting" : "verifyEmail.resendSubmit")}
            </Button>
          </form>
        </>
      )}
    </section>
  );
}

export function ForgotPasswordPage({ api, returnTo = "/account" }) {
  const { t } = useTranslation("account");
  const [values, setValues] = useState({ email: "" });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const formRef = useRef(null);

  async function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = validateEmailOnlyForm(values);
    setErrors(nextErrors);
    if (nextErrors.email) {
      formRef.current?.elements.namedItem("email")?.focus();
      return;
    }
    setSubmitting(true);
    try {
      await api.forgotPassword(values.email.trim().toLowerCase(), returnTo);
    } finally {
      setSubmitting(false);
      // ACC-003: always show the same confirmation, whether or not the
      // email actually had an account — the API response is generic too.
      setSent(true);
    }
  }

  if (sent) {
    return (
      <section className="account-auth-card" aria-labelledby="account-forgot-password-title">
        <header>
          <p className="account-eyebrow">{t("forgotPassword.eyebrow")}</p>
          <h1 id="account-forgot-password-title">{t("forgotPassword.title")}</h1>
        </header>
        <p role="status">{t("forgotPassword.sent")}</p>
        <a href={withReturnTo("/account/login", returnTo)}>{t("forgotPassword.backToLogin")}</a>
      </section>
    );
  }

  return (
    <section className="account-auth-card" aria-labelledby="account-forgot-password-title">
      <header>
        <p className="account-eyebrow">{t("forgotPassword.eyebrow")}</p>
        <h1 id="account-forgot-password-title">{t("forgotPassword.title")}</h1>
        <p>{t("forgotPassword.description")}</p>
      </header>
      <form onSubmit={handleSubmit} noValidate ref={formRef}>
        <label className="account-field" htmlFor="email">
          <span>{t("forgotPassword.emailLabel")}</span>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            aria-invalid={Boolean(errors.email)}
            value={values.email}
            onChange={(event) => setValues({ email: event.target.value })}
          />
          {errors.email && <small className="account-field-error">{t(`validation.${errors.email}`)}</small>}
        </label>
        <Button className="account-submit" disabled={submitting} type="submit" variant="primary">
          {t(submitting ? "forgotPassword.submitting" : "forgotPassword.submit")}
        </Button>
      </form>
      <p className="account-auth-switch"><a href={withReturnTo("/account/login", returnTo)}>{t("forgotPassword.backToLogin")}</a></p>
    </section>
  );
}

export function ResetPasswordPage({ api, returnTo = "/account" }) {
  const { t } = useTranslation("account");
  const token = useTokenFromLocation();
  const resetReturnTo = normalizeReturnTo(new URLSearchParams(window.location.search).get("returnTo")) === "/account"
    ? returnTo
    : new URLSearchParams(window.location.search).get("returnTo");
  const [values, setValues] = useState({ newPassword: "" });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState(token ? "form" : "missing-token");
  const formRef = useRef(null);

  async function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = validateNewPasswordForm(values);
    setErrors(nextErrors);
    if (nextErrors.newPassword) {
      formRef.current?.elements.namedItem("newPassword")?.focus();
      return;
    }
    setSubmitting(true);
    try {
      await api.resetPassword(token, values.newPassword);
      setStatus("success");
    } catch (error) {
      setStatus(error?.status === 400 ? "invalid" : "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="account-auth-card" aria-labelledby="account-reset-password-title">
      <header>
        <p className="account-eyebrow">{t("resetPassword.eyebrow")}</p>
        <h1 id="account-reset-password-title">{t("resetPassword.title")}</h1>
        {status === "form" && <p>{t("resetPassword.description")}</p>}
      </header>

      {status === "form" && (
        <form onSubmit={handleSubmit} noValidate ref={formRef}>
          <label className="account-field" htmlFor="newPassword">
            <span>{t("resetPassword.newPasswordLabel")}</span>
            <input
              id="newPassword"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              aria-invalid={Boolean(errors.newPassword)}
              value={values.newPassword}
              onChange={(event) => setValues({ newPassword: event.target.value })}
            />
            {errors.newPassword
              ? <small className="account-field-error">{t(`validation.${errors.newPassword}`)}</small>
              : <small>{t("resetPassword.passwordHint")}</small>}
          </label>
          <Button className="account-submit" disabled={submitting} type="submit" variant="primary">
            {t(submitting ? "resetPassword.submitting" : "resetPassword.submit")}
          </Button>
        </form>
      )}
      {status === "success" && (
        <>
          <p role="status">{t("resetPassword.success")}</p>
          <a className="ui-button ui-button--primary ui-button--lg" href={withReturnTo("/account/login", resetReturnTo)}>{t("resetPassword.loginLink")}</a>
        </>
      )}
      {(status === "invalid" || status === "missing-token") && (
        <p className="account-form-error" role="alert">
          {t(status === "missing-token" ? "resetPassword.missingToken" : "resetPassword.invalid")}
        </p>
      )}
      {status === "error" && <p className="account-form-error" role="alert">{t("errors.generic")}</p>}
    </section>
  );
}
