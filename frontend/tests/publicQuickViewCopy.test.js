import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const publicWebsite = readFileSync(new URL("../src/public/PublicWebsite.jsx", import.meta.url), "utf8");
const vietnameseTranslations = readFileSync(new URL("../src/i18n/locales/vi/public.json", import.meta.url), "utf8");
const englishTranslations = readFileSync(new URL("../src/i18n/locales/en/public.json", import.meta.url), "utf8");

test("Quick View localizes the link to the complete product viewer", () => {
  assert.match(publicWebsite, /key=\{`\$\{productId\}-\$\{retryNonce\}`\}[\s\S]*?mode="quick-view-full"/);
  assert.match(publicWebsite, /t\("quickView\.openFullViewer"\)/);
  assert.match(vietnameseTranslations, /"openFullViewer": "Mở trong trình xem đầy đủ"/);
  assert.match(englishTranslations, /"openFullViewer": "Open full viewer"/);
});
