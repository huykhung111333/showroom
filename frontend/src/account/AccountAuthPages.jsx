import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../components/ui/Button";
import {
  buildLoginPayload,
  buildRegistrationPayload,
  validateLoginForm,
  validateRegistrationForm,
} from "./accountAuth.js";
import { withReturnTo } from "./returnPath.js";

const FIELD_ORDER = ["displayName", "email", "password", "confirmPassword"];

export function AccountAuthPage({ googleAuthEnabled = false, mode, onAuthenticated, api, returnTo = "/account" }) {
  const { t } = useTranslation("account");
  const isRegister = mode === "register";
  const [values, setValues] = useState({
    displayName: "",
    email: "",
    password: "",
    confirmPassword: "",
    rememberMe: false,
  });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  // ACC-002: register() never authenticates — it always returns the same
  // generic message whether the email was new or already registered, so
  // this view has nothing to branch on besides "the request succeeded."
  const [registered, setRegistered] = useState(false);
  const formRef = useRef(null);

  function setField(field, value) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setServerError(null);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = isRegister
      ? validateRegistrationForm(values)
      : validateLoginForm(values);
    setErrors(nextErrors);
    const firstInvalid = FIELD_ORDER.find((field) => nextErrors[field]);
    if (firstInvalid) {
      formRef.current?.elements.namedItem(firstInvalid)?.focus();
      return;
    }

    setSubmitting(true);
    setServerError(null);
    try {
      if (isRegister) {
        await api.register({ ...buildRegistrationPayload(values), returnTo });
        setRegistered(true);
      } else {
        const payload = await api.login(buildLoginPayload(values));
        await onAuthenticated(payload);
      }
    } catch (error) {
      setServerError(authErrorKey(error, mode));
    } finally {
      setSubmitting(false);
    }
  }

  const fieldProps = (field) => ({
    id: `account-${mode}-${field}`,
    name: field,
    "aria-invalid": Boolean(errors[field]),
    "aria-describedby": errors[field] ? `account-${mode}-${field}-error` : undefined,
  });

  if (isRegister && registered) {
    return (
      <section className="account-auth-card" aria-labelledby="account-register-check-title">
        <header>
          <p className="account-eyebrow">{t("register.eyebrow")}</p>
          <h1 id="account-register-check-title">{t("register.checkEmailTitle")}</h1>
          <p>{t("register.checkEmailDescription")}</p>
        </header>
        <a className="ui-button ui-button--primary ui-button--lg" href={withReturnTo("/account/login", returnTo)}>{t("register.checkEmailLoginLink")}</a>
      </section>
    );
  }

  return (
    <section className="account-auth-card" aria-labelledby={`account-${mode}-title`}>
      <header>
        <p className="account-eyebrow">{t(`${mode}.eyebrow`)}</p>
        <h1 id={`account-${mode}-title`}>{t(`${mode}.title`)}</h1>
        <p>{t(`${mode}.description`)}</p>
      </header>

      <form onSubmit={handleSubmit} noValidate ref={formRef}>
        {isRegister && (
          <AuthField error={errors.displayName} label={t("fields.displayName")} mode={mode} name="displayName" t={t}>
            <input {...fieldProps("displayName")} autoComplete="name" maxLength={200} value={values.displayName} onChange={(event) => setField("displayName", event.target.value)} />
          </AuthField>
        )}
        <AuthField error={errors.email} label={t("fields.email")} mode={mode} name="email" t={t}>
          <input {...fieldProps("email")} autoComplete="email" inputMode="email" type="email" value={values.email} onChange={(event) => setField("email", event.target.value)} />
        </AuthField>
        <AuthField error={errors.password} hint={isRegister ? t("fields.passwordHint") : null} label={t("fields.password")} mode={mode} name="password" t={t}>
          <input {...fieldProps("password")} autoComplete={isRegister ? "new-password" : "current-password"} type="password" value={values.password} onChange={(event) => setField("password", event.target.value)} />
        </AuthField>
        {isRegister && (
          <AuthField error={errors.confirmPassword} label={t("fields.confirmPassword")} mode={mode} name="confirmPassword" t={t}>
            <input {...fieldProps("confirmPassword")} autoComplete="new-password" type="password" value={values.confirmPassword} onChange={(event) => setField("confirmPassword", event.target.value)} />
          </AuthField>
        )}
        {!isRegister && (
          <div className="account-login-extras">
            <label className="account-checkbox">
              <input type="checkbox" checked={values.rememberMe} onChange={(event) => setField("rememberMe", event.target.checked)} />
              <span>{t("login.rememberMe")}</span>
            </label>
            <a href={withReturnTo("/account/forgot-password", returnTo)}>{t("login.forgotPassword")}</a>
          </div>
        )}

        {serverError && <p className="account-form-error" role="alert">{t(`errors.${serverError}`)}</p>}
        <Button className="account-submit" disabled={submitting} type="submit" variant="primary">
          {t(submitting ? `${mode}.submitting` : `${mode}.submit`)}
        </Button>
      </form>
      {googleAuthEnabled && (
        <div className="account-oauth">
          <span>{t("google.orContinueWith")}</span>
          <a className="ui-button ui-button--secondary account-oauth-button" href={api.googleAuthorizationUrl(returnTo)}>
            {t("google.continue")}
          </a>
        </div>
      )}
      <p className="account-auth-switch">
        {t(`${mode}.switchPrompt`)}{" "}
        <a href={withReturnTo(isRegister ? "/account/login" : "/account/register", returnTo)}>
          {t(`${mode}.switchAction`)}
        </a>
      </p>
    </section>
  );
}

function AuthField({ children, error, hint, label, mode, name, t }) {
  return (
    <label className="account-field" htmlFor={`account-${mode}-${name}`}>
      <span>{label}</span>
      {children}
      {hint && !error && <small>{hint}</small>}
      {error && <small className="account-field-error" id={`account-${mode}-${name}-error`}>{t(`validation.${error}`)}</small>}
    </label>
  );
}

function authErrorKey(error, mode) {
  if (error?.name === "TimeoutError") return "timeout";
  if (mode === "login" && error?.status === 401) return "invalidCredentials";
  if (mode === "login" && error?.status === 423) return "locked";
  if (error?.status === 429) return "rateLimited";
  if (error?.status === 404) return "featureUnavailable";
  return "generic";
}
