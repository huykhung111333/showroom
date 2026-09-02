import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const adminApi = read("../src/admin/adminApi.js");
const adminApp = read("../src/admin/AdminApp.jsx");
const page = read("../src/admin/CommunityModerationPage.jsx");

describe("Community moderation workspace", () => {
  it("uses the System Admin API endpoints for list and moderation", () => {
    assert.match(adminApi, /\/admin\/community\/\$\{safeCollection\}/);
    assert.match(adminApi, /\/moderation/);
  });

  it("has a dedicated admin route and a paged, reason-coded moderation surface", () => {
    assert.match(adminApp, /\/admin\/community/);
    assert.match(page, /"HIDDEN"/);
    assert.match(page, /REASONS/);
    assert.match(page, /CompactPager/);
    assert.match(page, /AdminError/);
  });
});

function read(path) {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}
