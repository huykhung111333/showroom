import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  PUBLIC_BRAND,
  formatDocumentTitle,
  sanitizeDocumentText,
} from "../src/metadata/documentTitle.js";
import { ACCOUNT_ROUTE_KINDS } from "../src/account/accountRoutes.js";
import { ADMIN_ROUTE_TITLE_KEYS } from "../src/admin/adminDocumentTitles.js";
import { PUBLIC_DOCUMENT_TITLE_KEYS } from "../src/public/publicDocumentTitles.js";

const locales = ["en", "vi"];

function readLocale(locale, namespace) {
  return JSON.parse(readFileSync(
    new URL(`../src/i18n/locales/${locale}/${namespace}.json`, import.meta.url),
    "utf8",
  ));
}

describe("document title formatting", () => {
  it("sanitizes authored text and appends the selected brand", () => {
    assert.equal(
      formatDocumentTitle({
        pageTitle: "  <b>Aster</b>   lounge\nchair ",
        brand: PUBLIC_BRAND,
      }),
      "Aster lounge chair | Showroom 3D",
    );
  });

  it("keeps the brand intact when truncating the page title to 60 characters", () => {
    const title = formatDocumentTitle({
      pageTitle: "Sản phẩm ".repeat(12),
      brand: PUBLIC_BRAND,
    });

    assert.equal(Array.from(title).length, 60);
    assert.ok(title.endsWith(" | Showroom 3D"));
    assert.ok(title.includes("…"));
  });

  it("handles Unicode by code point instead of splitting a character", () => {
    const title = formatDocumentTitle({
      pageTitle: "🪑".repeat(80),
      brand: PUBLIC_BRAND,
    });

    assert.equal(Array.from(title).length, 60);
    assert.ok(!title.includes("�"));
  });

  it("returns the brand for an empty page title and supports a complete brand-first title", () => {
    assert.equal(formatDocumentTitle({ pageTitle: "", brand: PUBLIC_BRAND }), PUBLIC_BRAND);
    assert.equal(
      formatDocumentTitle({
        pageTitle: "Showroom 3D | Interactive products and spaces",
        brand: "",
      }),
      "Showroom 3D | Interactive products and spaces",
    );
  });

  it("exposes the sanitizer for public metadata descriptions", () => {
    assert.equal(sanitizeDocumentText("<p>  Clear   space </p>"), "Clear space");
  });
});

describe("document title mappings", () => {
  it("covers every public title in both locales", () => {
    for (const locale of locales) {
      const messages = readLocale(locale, "public").documentTitles;
      for (const key of Object.values(PUBLIC_DOCUMENT_TITLE_KEYS)) {
        assert.equal(typeof messages?.[key], "string", `${locale}.public.documentTitles.${key}`);
        assert.ok(messages[key].trim());
      }
    }
  });

  it("covers every account route in both locales", () => {
    for (const locale of locales) {
      const messages = readLocale(locale, "account").documentTitles;
      for (const kind of ACCOUNT_ROUTE_KINDS) {
        assert.equal(typeof messages?.[kind], "string", `${locale}.account.documentTitles.${kind}`);
        assert.ok(messages[kind].trim());
      }
    }
  });

  it("covers every admin route and shell state in both locales", () => {
    for (const locale of locales) {
      const messages = readLocale(locale, "admin").documentTitles;
      for (const key of Object.values(ADMIN_ROUTE_TITLE_KEYS)) {
        assert.equal(typeof messages?.[key], "string", `${locale}.admin.documentTitles.${key}`);
        assert.ok(messages[key].trim());
      }
      for (const key of ["loading", "login", "changePassword", "editEntity"]) {
        assert.equal(typeof messages?.[key], "string", `${locale}.admin.documentTitles.${key}`);
        assert.ok(messages[key].trim());
      }
    }
  });
});
