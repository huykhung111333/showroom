// Minimal, allowlist-only "rich text" parser for hotspot action.richBody.
//
// This deliberately never touches innerHTML / dangerouslySetInnerHTML and
// never interprets the input as HTML at all — it only recognizes a tiny,
// closed set of inline markers (**bold**, *italic*, [text](url)) and block
// shapes (paragraphs, "- " lists). Anything else, including literal
// "<script>", "<iframe>", "onerror=" etc., is never treated as markup — it
// falls through unchanged as a plain text token, so React renders it as
// inert text content (React escapes text children by construction). There
// is no sanitizer step because there is no HTML parsing step to sanitize.
//
// The AST is intentionally flat (no nesting bold-in-italic-in-link) to keep
// the surface small and easy to audit.

const MAX_INPUT_LENGTH = 20000;

export function parseRichBody(text) {
  const raw = typeof text === "string" ? text.slice(0, MAX_INPUT_LENGTH) : "";
  return raw
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map(parseBlock);
}

function parseBlock(blockText) {
  const rawLines = blockText.split("\n").map((line) => line.trim()).filter(Boolean);
  const isList = rawLines.length > 0 && rawLines.every((line) => /^[-*]\s+/.test(line));
  if (isList) {
    return {
      type: "list",
      items: rawLines.map((line) => parseInline(line.replace(/^[-*]\s+/, ""))),
    };
  }
  return {
    type: "paragraph",
    lines: rawLines.map((line) => parseInline(line)),
  };
}

const LINK_RE = /^\[([^[\]\n]{1,200})\]\(([^()\s]{1,2000})\)/;
const BOLD_RE = /^\*\*([^\n*]{1,500})\*\*|^__([^\n_]{1,500})__/;
const ITALIC_RE = /^\*([^\n*]{1,500})\*|^_([^\n_]{1,500})_/;

export function parseInline(text) {
  const tokens = [];
  let remaining = typeof text === "string" ? text : "";
  let buffer = "";

  function flushBuffer() {
    if (buffer) {
      tokens.push({ type: "text", value: buffer });
      buffer = "";
    }
  }

  while (remaining.length > 0) {
    const link = remaining.match(LINK_RE);
    if (link) {
      const href = link[2];
      if (isSafeRichBodyUrl(href)) {
        flushBuffer();
        tokens.push({ type: "link", href, value: link[1] });
        remaining = remaining.slice(link[0].length);
        continue;
      }
      // Unsafe scheme (javascript:, data:, etc.) — keep the literal text,
      // never build a clickable link out of it.
      buffer += link[1];
      remaining = remaining.slice(link[0].length);
      continue;
    }

    const bold = remaining.match(BOLD_RE);
    if (bold) {
      flushBuffer();
      tokens.push({ type: "bold", value: bold[1] ?? bold[2] });
      remaining = remaining.slice(bold[0].length);
      continue;
    }

    const italic = remaining.match(ITALIC_RE);
    if (italic) {
      flushBuffer();
      tokens.push({ type: "em", value: italic[1] ?? italic[2] });
      remaining = remaining.slice(italic[0].length);
      continue;
    }

    buffer += remaining[0];
    remaining = remaining.slice(1);
  }

  flushBuffer();
  return tokens;
}

function isSafeRichBodyUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
