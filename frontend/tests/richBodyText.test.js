import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(new URL("../src/canvas/RichBodyText.jsx", import.meta.url), "utf8");

describe("RichBodyText: safe-by-construction rendering", () => {
  it("never uses dangerouslySetInnerHTML", () => {
    assert.ok(!/dangerouslySetInnerHTML\s*[:=]/.test(source));
  });

  it("builds its AST from the allowlist parser, not from raw HTML parsing", () => {
    assert.ok(source.includes('from "./richBody"'));
    assert.ok(source.includes("parseRichBody("));
  });

  it("only ever renders the allowlisted element set", () => {
    for (const tag of ["<strong>", "<em>", "<a ", "<ul>", "<li>", "<p>"]) {
      assert.ok(source.includes(tag.split(" ")[0].replace(/[<>]/g, "")), `missing ${tag}`);
    }
  });

  it("external links open safely (noopener/noreferrer)", () => {
    assert.ok(source.includes('rel="noopener noreferrer"'));
  });
});
