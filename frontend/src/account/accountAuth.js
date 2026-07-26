const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN_LENGTH = 12;
const PASSWORD_MAX_LENGTH = 128;
const DISPLAY_NAME_MAX_LENGTH = 200;

export function validateLoginForm(values) {
  const errors = {};
  if (!EMAIL_PATTERN.test(normalizeEmail(values.email))) errors.email = "invalidEmail";
  if (!values.password) errors.password = "passwordRequired";
  return errors;
}

export function validateRegistrationForm(values) {
  const errors = validateLoginForm(values);
  const displayName = String(values.displayName ?? "").trim();
  const password = String(values.password ?? "");

  if (!displayName) errors.displayName = "displayNameRequired";
  else if (displayName.length > DISPLAY_NAME_MAX_LENGTH) errors.displayName = "displayNameLength";

  if (password && (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH)) {
    errors.password = "passwordLength";
  }
  if (values.confirmPassword !== password) errors.confirmPassword = "passwordMismatch";
  return errors;
}

export function validateEmailOnlyForm(values) {
  const errors = {};
  if (!EMAIL_PATTERN.test(normalizeEmail(values.email))) errors.email = "invalidEmail";
  return errors;
}

export function validateNewPasswordForm(values) {
  const errors = {};
  const password = String(values.newPassword ?? "");
  if (!password || password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    errors.newPassword = "passwordLength";
  }
  return errors;
}

export function buildLoginPayload(values) {
  return {
    email: normalizeEmail(values.email),
    password: String(values.password ?? ""),
    rememberMe: values.rememberMe === true,
  };
}

export function buildRegistrationPayload(values) {
  return {
    displayName: String(values.displayName ?? "").trim(),
    email: normalizeEmail(values.email),
    password: String(values.password ?? ""),
  };
}

function normalizeEmail(value) {
  return String(value ?? "").trim().toLowerCase();
}
