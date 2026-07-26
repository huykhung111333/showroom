import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildLoginPayload,
  buildRegistrationPayload,
  validateEmailOnlyForm,
  validateLoginForm,
  validateNewPasswordForm,
  validateRegistrationForm,
} from "../src/account/accountAuth.js";

describe("customer login form", () => {
  it("normalizes email and emits only the locked API fields", () => {
    const values = {
      email: "  PERSON@Example.COM ",
      password: "a secure password",
      rememberMe: true,
      accountType: "STAFF",
    };

    assert.deepEqual(validateLoginForm(values), {});
    assert.deepEqual(buildLoginPayload(values), {
      email: "person@example.com",
      password: "a secure password",
      rememberMe: true,
    });
  });

  it("reports required email and password fields", () => {
    assert.deepEqual(validateLoginForm({ email: "bad", password: "" }), {
      email: "invalidEmail",
      password: "passwordRequired",
    });
  });
});

describe("customer registration form", () => {
  it("trims identity fields and never emits privileged fields", () => {
    const values = {
      displayName: "  Nguyen An  ",
      email: " AN@example.com ",
      password: "123456789012",
      confirmPassword: "123456789012",
      role: "SYSTEM_ADMIN",
      organizationId: "org-1",
      accountType: "STAFF",
    };

    assert.deepEqual(validateRegistrationForm(values), {});
    assert.deepEqual(buildRegistrationPayload(values), {
      displayName: "Nguyen An",
      email: "an@example.com",
      password: "123456789012",
    });
  });

  it("validates display name, password policy, and confirmation", () => {
    assert.deepEqual(
      validateRegistrationForm({
        displayName: " ",
        email: "person@example.com",
        password: "short",
        confirmPassword: "different",
      }),
      {
        displayName: "displayNameRequired",
        password: "passwordLength",
        confirmPassword: "passwordMismatch",
      },
    );
  });
});

describe("ACC-002/ACC-003 recovery forms", () => {
  it("validateEmailOnlyForm requires a well-formed email", () => {
    assert.deepEqual(validateEmailOnlyForm({ email: "person@example.com" }), {});
    assert.deepEqual(validateEmailOnlyForm({ email: "not-an-email" }), { email: "invalidEmail" });
    assert.deepEqual(validateEmailOnlyForm({ email: "" }), { email: "invalidEmail" });
  });

  it("validateNewPasswordForm enforces the 12-128 character policy", () => {
    assert.deepEqual(validateNewPasswordForm({ newPassword: "a-valid-password" }), {});
    assert.deepEqual(validateNewPasswordForm({ newPassword: "short" }), { newPassword: "passwordLength" });
    assert.deepEqual(validateNewPasswordForm({ newPassword: "" }), { newPassword: "passwordLength" });
    assert.deepEqual(validateNewPasswordForm({ newPassword: "x".repeat(129) }), { newPassword: "passwordLength" });
  });
});
