import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const { parseRichBody, parseInline } = await import("../src/canvas/richBody.js");
const source = readFileSync(new URL("../src/canvas/richBody.js", import.meta.url), "utf8");

describe("richBody: never touches innerHTML", () => {
  it("the module never assigns innerHTML or uses dangerouslySetInnerHTML", () => {
    assert.ok(!/dangerouslySetInnerHTML\s*[:=]/.test(source));
    assert.ok(!/\.innerHTML\s*=/.test(source));
  });
});

describe("parseInline: allowlisted markers", () => {
  it("parses bold with ** and __", () => {
    assert.deepEqual(parseInline("**bold**"), [{ type: "bold", value: "bold" }]);
    assert.deepEqual(parseInline("__bold__"), [{ type: "bold", value: "bold" }]);
  });

  it("parses italic with * and _", () => {
    assert.deepEqual(parseInline("*em*"), [{ type: "em", value: "em" }]);
    assert.deepEqual(parseInline("_em_"), [{ type: "em", value: "em" }]);
  });

  it("parses a safe http(s) link", () => {
    assert.deepEqual(parseInline("[docs](https://example.com/a)"), [
      { type: "link", href: "https://example.com/a", value: "docs" },
    ]);
    assert.deepEqual(parseInline("[docs](http://example.com/a)"), [
      { type: "link", href: "http://example.com/a", value: "docs" },
    ]);
  });

  it("mixes plain text with markers in order", () => {
    assert.deepEqual(parseInline("see **this** and *that*"), [
      { type: "text", value: "see " },
      { type: "bold", value: "this" },
      { type: "text", value: " and " },
      { type: "em", value: "that" },
    ]);
  });

  it("plain text with no markers is a single text token", () => {
    assert.deepEqual(parseInline("hello world"), [{ type: "text", value: "hello world" }]);
  });

  it("empty string yields no tokens", () => {
    assert.deepEqual(parseInline(""), []);
  });
});

describe("parseInline: XSS payloads are never interpreted as HTML", () => {
  it("a raw <script> tag becomes an inert text token, not an html token", () => {
    const tokens = parseInline("<script>alert(1)</script>");
    assert.ok(tokens.every((tok) => tok.type === "text"));
    assert.equal(tokens.map((t) => t.value).join(""), "<script>alert(1)</script>");
  });

  it("a raw <iframe> tag becomes an inert text token", () => {
    const tokens = parseInline('<iframe src="evil.example"></iframe>');
    assert.ok(tokens.every((tok) => tok.type === "text"));
  });

  it("an onerror= attribute string is never treated as an attribute", () => {
    const tokens = parseInline('<img src=x onerror=alert(1)>');
    assert.ok(tokens.every((tok) => tok.type === "text"));
  });

  it("a javascript: link is rejected — no link token is produced, input stays inert text", () => {
    const tokens = parseInline("[click me](javascript:alert(1))");
    assert.ok(!tokens.some((tok) => tok.type === "link"), "must not produce a link token for javascript:");
    assert.ok(tokens.every((tok) => tok.type === "text"), "fallback must only be plain text");
    assert.ok(tokens.map((t) => t.value ?? "").join("").includes("click me"));
  });

  it("a data: link is rejected", () => {
    const tokens = parseInline("[x](data:text/html,<script>alert(1)</script>)");
    assert.ok(!tokens.some((tok) => tok.type === "link"));
  });

  it("a vbscript: link is rejected", () => {
    const tokens = parseInline("[x](vbscript:msgbox(1))");
    assert.ok(!tokens.some((tok) => tok.type === "link"));
  });

  it("no token type other than text/bold/em/link is ever produced for adversarial input", () => {
    const payloads = [
      "<svg onload=alert(1)>",
      "<a href=\"javascript:alert(1)\">click</a>",
      "**bold** <script>alert(1)</script> *em*",
      "[a](javascript:alert(1))[b](https://ok.example)",
    ];
    const allowedTypes = new Set(["text", "bold", "em", "link"]);
    for (const payload of payloads) {
      for (const token of parseInline(payload)) {
        assert.ok(allowedTypes.has(token.type), `unexpected token type for payload: ${payload}`);
      }
    }
  });

  it("a link with a safe href mixed into an otherwise malicious payload still only extracts the safe link", () => {
    const tokens = parseInline("[a](javascript:alert(1))[b](https://ok.example)");
    const links = tokens.filter((t) => t.type === "link");
    assert.equal(links.length, 1);
    assert.equal(links[0].href, "https://ok.example");
  });
});

describe("parseRichBody: block structure", () => {
  it("splits paragraphs on blank lines", () => {
    const blocks = parseRichBody("first paragraph\n\nsecond paragraph");
    assert.equal(blocks.length, 2);
    assert.equal(blocks[0].type, "paragraph");
    assert.equal(blocks[1].type, "paragraph");
  });

  it("treats consecutive '- ' lines as a list", () => {
    const blocks = parseRichBody("- one\n- two\n- three");
    assert.equal(blocks.length, 1);
    assert.equal(blocks[0].type, "list");
    assert.equal(blocks[0].items.length, 3);
    assert.deepEqual(blocks[0].items[0], [{ type: "text", value: "one" }]);
  });

  it("treats consecutive '* ' lines as a list too", () => {
    const blocks = parseRichBody("* one\n* two");
    assert.equal(blocks[0].type, "list");
    assert.equal(blocks[0].items.length, 2);
  });

  it("a block that mixes list and non-list lines is treated as a paragraph, not a list", () => {
    const blocks = parseRichBody("- one\nnot a list item");
    assert.equal(blocks[0].type, "paragraph");
  });

  it("empty or whitespace-only input yields no blocks", () => {
    assert.deepEqual(parseRichBody(""), []);
    assert.deepEqual(parseRichBody("   \n\n  "), []);
    assert.deepEqual(parseRichBody(null), []);
    assert.deepEqual(parseRichBody(undefined), []);
  });

  it("multi-line paragraph keeps each line as a separate inline-token array (soft breaks)", () => {
    const blocks = parseRichBody("line one\nline two");
    assert.equal(blocks[0].type, "paragraph");
    assert.equal(blocks[0].lines.length, 2);
  });

  it("caps pathologically long input instead of hanging", () => {
    const huge = "a".repeat(50000);
    const blocks = parseRichBody(huge);
    assert.ok(blocks.length >= 1);
  });
});
