import { parseRichBody } from "./richBody";

// Renders hotspot action.richBody using only React elements built from the
// allowlist AST in richBody.js — no dangerouslySetInnerHTML, no HTML
// parsing. React escapes all text children by construction, so this is safe
// by construction rather than by sanitization.
export function RichBodyText({ text }) {
  const blocks = parseRichBody(text);
  if (blocks.length === 0) return null;
  return (
    <>
      {blocks.map((block, blockIndex) =>
        block.type === "list" ? (
          <ul key={blockIndex}>
            {block.items.map((tokens, itemIndex) => (
              <li key={itemIndex}>{renderInline(tokens)}</li>
            ))}
          </ul>
        ) : (
          <p key={blockIndex}>
            {block.lines.map((tokens, lineIndex) => (
              <span key={lineIndex}>
                {lineIndex > 0 && <br />}
                {renderInline(tokens)}
              </span>
            ))}
          </p>
        ),
      )}
    </>
  );
}

function renderInline(tokens) {
  return tokens.map((token, index) => {
    switch (token.type) {
      case "bold":
        return <strong key={index}>{token.value}</strong>;
      case "em":
        return <em key={index}>{token.value}</em>;
      case "link":
        return (
          <a key={index} href={token.href} rel="noopener noreferrer" target="_blank">
            {token.value}
          </a>
        );
      default:
        return token.value;
    }
  });
}
