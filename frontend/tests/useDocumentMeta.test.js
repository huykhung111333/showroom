import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sanitizeMetaText } from "../src/public/useDocumentMeta.js";

describe("META-002 sanitizeMetaText", () => {
  it("strips HTML-like tags from authored content", () => {
    assert.equal(sanitizeMetaText("<b>Bold</b> chair <script>alert(1)</script>"), "Bold chair alert(1)");
  });

  it("collapses whitespace and trims", () => {
    assert.equal(sanitizeMetaText("  a   lot\n\nof   space  "), "a lot of space");
  });

  it("truncates to the given max length with an ellipsis", () => {
    const long = "x".repeat(200);
    const result = sanitizeMetaText(long, 160);
    assert.equal(result.length, 160);
    assert.ok(result.endsWith("…"));
  });

  it("returns an empty string for empty/null/undefined input", () => {
    assert.equal(sanitizeMetaText(""), "");
    assert.equal(sanitizeMetaText(null), "");
    assert.equal(sanitizeMetaText(undefined), "");
  });
});
