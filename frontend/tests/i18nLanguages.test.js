import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  DEFAULT_LANGUAGE,
  FALLBACK_LANGUAGE,
  SUPPORTED_LANGUAGES,
  LANGUAGE_STORAGE_KEY,
  isValidLanguage,
  readStoredLanguage,
  writeStoredLanguage,
} from "../src/i18n/languages.js";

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

describe("i18n language configuration", () => {
  it("defines vi as the default language and en as the fallback", () => {
    assert.equal(DEFAULT_LANGUAGE, "vi");
    assert.equal(FALLBACK_LANGUAGE, "en");
  });

  it("supports exactly vi and en", () => {
    assert.deepEqual(
      SUPPORTED_LANGUAGES.map((entry) => entry.code),
      ["vi", "en"],
    );
  });

  it("uses the showroom.language storage key", () => {
    assert.equal(LANGUAGE_STORAGE_KEY, "showroom.language");
  });
});

describe("isValidLanguage", () => {
  it("accepts exact supported codes", () => {
    assert.equal(isValidLanguage("vi"), true);
    assert.equal(isValidLanguage("en"), true);
  });

  it("rejects unknown codes", () => {
    assert.equal(isValidLanguage("fr"), false);
  });

  it("rejects case variants", () => {
    assert.equal(isValidLanguage("VI"), false);
    assert.equal(isValidLanguage("En"), false);
  });

  it("rejects regional variants", () => {
    assert.equal(isValidLanguage("vi-VN"), false);
    assert.equal(isValidLanguage("en-US"), false);
  });

  it("rejects empty strings and non-string values", () => {
    assert.equal(isValidLanguage(""), false);
    assert.equal(isValidLanguage(null), false);
    assert.equal(isValidLanguage(undefined), false);
    assert.equal(isValidLanguage(42), false);
    assert.equal(isValidLanguage({}), false);
  });
});

describe("readStoredLanguage", () => {
  it("returns the default language when nothing is stored", () => {
    assert.equal(readStoredLanguage(fakeStorage()), DEFAULT_LANGUAGE);
  });

  it("returns the stored value when it is valid", () => {
    assert.equal(readStoredLanguage(fakeStorage({ "showroom.language": "en" })), "en");
  });

  it("falls back to the default language for invalid saved values", () => {
    assert.equal(readStoredLanguage(fakeStorage({ "showroom.language": "fr" })), DEFAULT_LANGUAGE);
    assert.equal(readStoredLanguage(fakeStorage({ "showroom.language": "VI" })), DEFAULT_LANGUAGE);
    assert.equal(readStoredLanguage(fakeStorage({ "showroom.language": "vi-VN" })), DEFAULT_LANGUAGE);
    assert.equal(readStoredLanguage(fakeStorage({ "showroom.language": "" })), DEFAULT_LANGUAGE);
  });

  it("falls back to the default language when storage is unavailable", () => {
    assert.equal(readStoredLanguage(undefined), DEFAULT_LANGUAGE);
  });

  it("falls back to the default language when storage throws", () => {
    const throwingStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
    };
    assert.equal(readStoredLanguage(throwingStorage), DEFAULT_LANGUAGE);
  });
});

describe("writeStoredLanguage", () => {
  it("persists a valid language", () => {
    const storage = fakeStorage();
    writeStoredLanguage("en", storage);
    assert.equal(storage.getItem(LANGUAGE_STORAGE_KEY), "en");
  });

  it("does not persist an invalid language", () => {
    const storage = fakeStorage();
    writeStoredLanguage("fr", storage);
    assert.equal(storage.getItem(LANGUAGE_STORAGE_KEY), null);
  });

  it("does not throw when storage is unavailable", () => {
    assert.doesNotThrow(() => writeStoredLanguage("en", undefined));
  });

  it("does not throw when storage.setItem throws", () => {
    const throwingStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota exceeded");
      },
    };
    assert.doesNotThrow(() => writeStoredLanguage("en", throwingStorage));
  });
});
