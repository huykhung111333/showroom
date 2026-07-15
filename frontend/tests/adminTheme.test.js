import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  THEME_STORAGE_KEY,
  DEFAULT_THEME_PREFERENCE,
  THEME_PREFERENCES,
  isValidThemePreference,
  readStoredThemePreference,
  writeStoredThemePreference,
  resolveEffectiveTheme,
  applyEffectiveTheme,
  initAdminTheme,
} from "../src/admin/theme.js";

function fakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value;
    },
    _data: data,
  };
}

function fakeRoot() {
  const attrs = {};
  return {
    setAttribute: (key, value) => {
      attrs[key] = value;
    },
    getAttribute: (key) => (key in attrs ? attrs[key] : null),
  };
}

describe("admin theme configuration", () => {
  it("defaults to system and supports exactly system/light/dark", () => {
    assert.equal(DEFAULT_THEME_PREFERENCE, "system");
    assert.deepEqual(THEME_PREFERENCES, ["system", "light", "dark"]);
  });

  it("uses the showroom.adminTheme storage key, distinct from the i18n key", () => {
    assert.equal(THEME_STORAGE_KEY, "showroom.adminTheme");
  });
});

describe("isValidThemePreference", () => {
  it("accepts exact supported values", () => {
    assert.equal(isValidThemePreference("system"), true);
    assert.equal(isValidThemePreference("light"), true);
    assert.equal(isValidThemePreference("dark"), true);
  });

  it("rejects unknown or malformed values", () => {
    assert.equal(isValidThemePreference("Dark"), false);
    assert.equal(isValidThemePreference("auto"), false);
    assert.equal(isValidThemePreference(""), false);
    assert.equal(isValidThemePreference(null), false);
    assert.equal(isValidThemePreference(undefined), false);
    assert.equal(isValidThemePreference(42), false);
  });
});

describe("readStoredThemePreference", () => {
  it("returns system when nothing is stored", () => {
    assert.equal(readStoredThemePreference(fakeStorage()), "system");
  });

  it("returns the stored value when valid", () => {
    assert.equal(readStoredThemePreference(fakeStorage({ "showroom.adminTheme": "dark" })), "dark");
    assert.equal(readStoredThemePreference(fakeStorage({ "showroom.adminTheme": "light" })), "light");
  });

  it("falls back to system for an invalid saved value", () => {
    assert.equal(readStoredThemePreference(fakeStorage({ "showroom.adminTheme": "Dark" })), "system");
    assert.equal(readStoredThemePreference(fakeStorage({ "showroom.adminTheme": "" })), "system");
  });

  it("falls back to system when storage is unavailable or throws", () => {
    assert.equal(readStoredThemePreference(undefined), "system");
    const throwingStorage = { getItem: () => { throw new Error("blocked"); } };
    assert.equal(readStoredThemePreference(throwingStorage), "system");
  });
});

describe("writeStoredThemePreference", () => {
  it("persists a valid preference", () => {
    const storage = fakeStorage();
    writeStoredThemePreference("dark", storage);
    assert.equal(storage.getItem(THEME_STORAGE_KEY), "dark");
  });

  it("does not persist an invalid preference", () => {
    const storage = fakeStorage();
    writeStoredThemePreference("auto", storage);
    assert.equal(storage.getItem(THEME_STORAGE_KEY), null);
  });

  it("does not throw when storage is unavailable or setItem throws", () => {
    assert.doesNotThrow(() => writeStoredThemePreference("dark", undefined));
    const throwingStorage = { getItem: () => null, setItem: () => { throw new Error("quota exceeded"); } };
    assert.doesNotThrow(() => writeStoredThemePreference("dark", throwingStorage));
  });
});

describe("resolveEffectiveTheme", () => {
  it("resolves explicit light/dark regardless of OS preference", () => {
    assert.equal(resolveEffectiveTheme("light", true), "light");
    assert.equal(resolveEffectiveTheme("dark", false), "dark");
  });

  it("resolves system to the OS preference", () => {
    assert.equal(resolveEffectiveTheme("system", true), "dark");
    assert.equal(resolveEffectiveTheme("system", false), "light");
  });
});

describe("applyEffectiveTheme", () => {
  it("sets data-admin-theme on the given root", () => {
    const root = fakeRoot();
    applyEffectiveTheme("dark", root);
    assert.equal(root.getAttribute("data-admin-theme"), "dark");
  });

  it("normalizes any non-dark value to light", () => {
    const root = fakeRoot();
    applyEffectiveTheme("system", root);
    assert.equal(root.getAttribute("data-admin-theme"), "light");
  });

  it("does not throw when root is missing", () => {
    assert.doesNotThrow(() => applyEffectiveTheme("dark", null));
  });
});

describe("initAdminTheme", () => {
  it("applies the stored preference resolved against the injected media query", () => {
    const storage = fakeStorage({ "showroom.adminTheme": "system" });
    const root = fakeRoot();
    const matchMedia = () => ({ matches: true });
    const result = initAdminTheme({ storage, root, matchMedia });
    assert.deepEqual(result, { preference: "system", effective: "dark" });
    assert.equal(root.getAttribute("data-admin-theme"), "dark");
  });

  it("prefers an explicit stored override over the OS preference", () => {
    const storage = fakeStorage({ "showroom.adminTheme": "light" });
    const root = fakeRoot();
    const matchMedia = () => ({ matches: true });
    const result = initAdminTheme({ storage, root, matchMedia });
    assert.deepEqual(result, { preference: "light", effective: "light" });
    assert.equal(root.getAttribute("data-admin-theme"), "light");
  });

  it("treats a missing matchMedia as light (no OS signal available)", () => {
    const storage = fakeStorage();
    const root = fakeRoot();
    const result = initAdminTheme({ storage, root, matchMedia: null });
    assert.deepEqual(result, { preference: "system", effective: "light" });
  });
});
