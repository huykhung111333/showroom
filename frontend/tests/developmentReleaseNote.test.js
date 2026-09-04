import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(new URL("../src/release-notes/developmentReleaseNote.js", import.meta.url), "utf8");
const adminSource = readFileSync(new URL("../src/admin/AdminApp.jsx", import.meta.url), "utf8");
const publicSource = readFileSync(new URL("../src/public/PublicWebsite.jsx", import.meta.url), "utf8");

test("development release note describes this demo release in Vietnamese only", () => {
  assert.match(source, /import\.meta\.env\.DEV/);
  assert.match(source, /Bản phát hành Trải nghiệm sản phẩm — Bản demo/);
  assert.match(source, /Dữ liệu minh hoạ \(demo\)/);
  assert.match(source, /không được phát hành ở môi trường chính thức/);
  assert.doesNotMatch(source, /Demo release|illustrative data|Production-only|Quick View/, "Development release-note copy must not introduce English prose");
  assert.match(adminSource, /await import\("\.\.\/release-notes\/developmentReleaseNote\.js"\)/);
  assert.match(publicSource, /await import\("\.\.\/release-notes\/developmentReleaseNote\.js"\)/);
  assert.match(adminSource, /import\.meta\.env\.VITE_E2E !== "true"/);
  assert.match(publicSource, /import\.meta\.env\.VITE_E2E !== "true"/);
});
