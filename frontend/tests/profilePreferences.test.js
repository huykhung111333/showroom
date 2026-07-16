import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  applyProfilePreferences,
  buildProfileDraft,
  validateProfileDraft,
} from "../src/account/profilePreferences.js";

describe("profile preference hydration", () => {
  it("uses signed-in locale and theme as the rendered source of truth", async () => {
    const changes = [];
    const attributes = new Map();
    await applyProfilePreferences(
      { locale: "en", theme: "dark" },
      {
        i18n: { language: "vi", changeLanguage: async (locale) => changes.push(locale) },
        root: { setAttribute: (name, value) => attributes.set(name, value) },
        matchMedia: () => ({ matches: false }),
      },
    );

    assert.deepEqual(changes, ["en"]);
    assert.equal(attributes.get("data-account-theme"), "dark");
  });

  it("resolves system theme from the live OS preference", async () => {
    const attributes = new Map();
    await applyProfilePreferences(
      { locale: "vi", theme: "system" },
      {
        i18n: { language: "vi", changeLanguage: async () => assert.fail("locale already matches") },
        root: { setAttribute: (name, value) => attributes.set(name, value) },
        matchMedia: () => ({ matches: true }),
      },
    );
    assert.equal(attributes.get("data-account-theme"), "dark");
  });
});

describe("profile draft", () => {
  it("builds editable fields while keeping email out of the write draft", () => {
    assert.deepEqual(buildProfileDraft({
      user: { displayName: "An", email: "an@example.com", accountType: "CUSTOMER" },
      profile: { locale: "vi", theme: "system", timezone: "Asia/Ho_Chi_Minh", isHistoryEnabled: true },
    }), {
      displayName: "An",
      locale: "vi",
      theme: "system",
      timezone: "Asia/Ho_Chi_Minh",
      isHistoryEnabled: true,
    });
  });

  it("validates bounded display name and required timezone", () => {
    assert.deepEqual(validateProfileDraft({ displayName: " ", locale: "xx", theme: "purple", timezone: "" }), {
      displayName: "displayNameRequired",
      locale: "localeInvalid",
      theme: "themeInvalid",
      timezone: "timezoneRequired",
    });
  });
});
