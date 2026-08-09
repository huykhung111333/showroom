import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import {
  resolveProductionAsset,
  shouldGzip,
} from "../scripts/serve-production.js";

test("production performance server keeps paths inside dist", () => {
  const distDir = path.resolve("workspace", "frontend", "dist");
  assert.equal(
    resolveProductionAsset("/assets/app.js", distDir),
    path.join(distDir, "assets", "app.js"),
  );
  assert.equal(resolveProductionAsset("/%2e%2e%2fpackage.json", distDir), null);
});

test("production performance server gzips text but not pre-compressed images", () => {
  assert.equal(shouldGzip("app.js", "br, gzip, deflate"), true);
  assert.equal(shouldGzip("image.png", "gzip"), false);
});
