import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";

it("keeps guest community drafts client-side and requires a second submit", () => {
  const source = readFileSync(new URL("../src/public/components/CommunityPanel.jsx", import.meta.url), "utf8");
  assert.match(source, /saveAccountIntent\(/);
  assert.match(source, /readAccountIntent\(/);
  assert.match(source, /if \(!state\.customer\)/);
  assert.match(source, /setPromptOpen\(true\)/);
  assert.match(source, /await api\.create/);
});
