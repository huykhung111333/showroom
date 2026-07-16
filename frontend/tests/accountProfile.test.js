import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";

it("wires the customer profile route without importing Admin or R3F", () => {
  const app = readFileSync(new URL("../src/account/AccountApp.jsx", import.meta.url), "utf8");
  const page = readFileSync(new URL("../src/account/ProfilePage.jsx", import.meta.url), "utf8");

  assert.match(app, /route\.kind === "profile"/);
  assert.match(app, /accountProfileEnabled/);
  assert.match(page, /readOnly/);
  assert.match(page, /isHistoryEnabled/);
  assert.doesNotMatch(page, /from ["'][^"']*(?:admin|three|viewer|editor)/i);
});
