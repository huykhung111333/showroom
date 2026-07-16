import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { avatarInitials, createAvatarPreview, createProfileApi, validateAvatarFile } from "../src/account/profileApi.js";

describe("avatar editor helpers", () => {
  it("validates the locked image types and five-megabyte limit", () => {
    assert.equal(validateAvatarFile({ type: "image/png", size: 1024 }), null);
    assert.equal(validateAvatarFile({ type: "image/svg+xml", size: 1024 }), "type");
    assert.equal(validateAvatarFile({ type: "image/jpeg", size: 5 * 1024 * 1024 + 1 }), "size");
  });

  it("provides a stable initials fallback", () => {
    assert.equal(avatarInitials("  Nguyen Van An "), "NA");
    assert.equal(avatarInitials(""), "?");
  });

  it("revokes object URLs exactly once", () => {
    const revoked = [];
    const preview = createAvatarPreview({}, {
      createObjectURL: () => "blob:preview",
      revokeObjectURL: (url) => revoked.push(url),
    });
    assert.equal(preview.url, "blob:preview");
    preview.revoke();
    preview.revoke();
    assert.deepEqual(revoked, ["blob:preview"]);
  });
});

describe("profile avatar API", () => {
  it("runs initiate, local content upload, complete and delete with CSRF", async () => {
    const calls = [];
    const responses = [
      jsonResponse(201, { uploadId: "upload-1", uploadUrl: "/api/profile/avatar-uploads/upload-1/content", headers: { "Content-Type": "image/png" } }),
      new Response(null, { status: 204 }),
      jsonResponse(200, { avatarUrl: "/api/profile/avatar-content" }),
      new Response(null, { status: 204 }),
    ];
    const api = createProfileApi({
      baseUrl: "https://api.example.test",
      csrfTokenProvider: () => "csrf-1",
      fetchImpl: async (url, options) => {
        calls.push({ url, options });
        return responses.shift();
      },
    });
    const file = new Blob(["avatar"], { type: "image/png" });

    const initiated = await api.initiateAvatarUpload(file);
    await api.uploadAvatarContent(initiated, file);
    const completed = await api.completeAvatarUpload(initiated.uploadId);
    await api.deleteAvatar();

    assert.equal(completed.avatarUrl, "https://api.example.test/api/profile/avatar-content");
    assert.deepEqual(calls.map((call) => call.options.method), ["POST", "PUT", "POST", "DELETE"]);
    assert.ok(calls.every((call) => call.options.headers["X-CSRF-Token"] === "csrf-1"));
    assert.equal(calls[1].options.body, file);
  });

  it("does not leak session credentials or CSRF to an external signed upload URL", async () => {
    let uploadRequest;
    const api = createProfileApi({
      baseUrl: "https://api.example.test",
      csrfTokenProvider: () => "private-csrf",
      fetchImpl: async (url, options) => {
        uploadRequest = { url, options };
        return new Response(null, { status: 200 });
      },
    });
    await api.uploadAvatarContent({ uploadUrl: "https://storage.example.test/signed", headers: { "Content-Type": "image/webp" } }, new Blob(["x"], { type: "image/webp" }));
    assert.equal(uploadRequest.options.credentials, undefined);
    assert.equal(uploadRequest.options.headers["X-CSRF-Token"], undefined);
  });
});

it("integrates the shared editor into customer and staff profiles", () => {
  const editor = readFileSync(new URL("../src/account/AvatarPicture.jsx", import.meta.url), "utf8");
  const customer = readFileSync(new URL("../src/account/ProfilePage.jsx", import.meta.url), "utf8");
  const staff = readFileSync(new URL("../src/admin/ProfilePage.jsx", import.meta.url), "utf8");
  assert.match(editor, /preserveAspectRatio="xMidYMid slice"/);
  assert.match(editor, /useEffect\(\(\) => \(\) => preview\?\.revoke\(\), \[preview\]\)/);
  assert.match(customer, /<AvatarEditor/);
  assert.match(staff, /<AvatarEditor/);
});

function jsonResponse(status, value) {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
}
