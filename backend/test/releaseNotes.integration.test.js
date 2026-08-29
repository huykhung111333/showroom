import assert from "node:assert/strict";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.PUBLIC_STORAGE_BASE_URL ??= "http://cdn.example/storage";

const [{ default: prisma }, { shutdownServer, startServer }, { assertAssetCanBeDeleted }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
  import("../src/lib/assetService.js"),
]);

let server;
let apiBaseUrl;
const createdReleaseNoteIds = [];
const createdAssetIds = [];

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  if (createdReleaseNoteIds.length > 0) {
    await prisma.releaseNote.deleteMany({ where: { id: { in: createdReleaseNoteIds } } });
  }
  if (createdAssetIds.length > 0) {
    await prisma.asset.deleteMany({ where: { id: { in: createdAssetIds } } });
  }
  await shutdownServer(server);
});

async function request(path, options = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const body = response.status === 204 ? null : await response.json();
  return { response, body };
}

function adminHeaders(headers = {}) {
  return { "x-admin-api-key": process.env.ADMIN_API_KEY, ...headers };
}

test("publishes immutable release notes and exposes only published notes publicly", async () => {
  const draft = await request("/admin/release-notes", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      title: "Release note test",
      body: {
        type: "doc",
        content: [
          { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "New feature" }] },
          { type: "paragraph", content: [{ type: "text", text: "A public change." }] },
        ],
      },
    }),
  });

  assert.equal(draft.response.status, 201);
  createdReleaseNoteIds.push(draft.body.id);
  assert.equal(draft.body.status, "DRAFT");

  const beforePublish = await request("/release-notes");
  assert.equal(beforePublish.response.status, 200);
  assert.equal(beforePublish.body.data.some((note) => note.id === draft.body.id), false);

  const published = await request(`/admin/release-notes/${draft.body.id}/publish`, {
    method: "POST",
    headers: adminHeaders(),
  });
  assert.equal(published.response.status, 200);
  assert.equal(published.body.status, "PUBLISHED");
  assert.ok(published.body.publishedAt);

  const publicNotes = await request("/release-notes?limit=10");
  assert.equal(publicNotes.response.status, 200);
  const publicNote = publicNotes.body.data.find((note) => note.id === draft.body.id);
  assert.deepEqual(publicNote.body, published.body.body);
  assert.equal(publicNote.createdByUserId, undefined);

  const mutation = await request(`/admin/release-notes/${draft.body.id}`, {
    method: "PATCH",
    headers: adminHeaders(),
    body: JSON.stringify({ title: "Edited after publish" }),
  });
  assert.equal(mutation.response.status, 409);
});

test("rejects rich-text nodes and links outside the supported safe document schema", async () => {
  const result = await request("/admin/release-notes", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      title: "Unsafe content",
      body: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] }],
      },
    }),
  });

  assert.equal(result.response.status, 400);
  assert.equal(result.body.message, "Invalid request body");
});

test("resolves note images at response time and keeps them protected as Asset references", async () => {
  const image = await prisma.asset.create({
    data: { key: "images/release-note-test.png", kind: "IMAGE", status: "READY" },
  });
  createdAssetIds.push(image.id);
  const draft = await request("/admin/release-notes", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      title: "Release note image",
      body: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Image below" }] },
          { type: "image", attrs: { assetId: image.id, altText: "Release visual" } },
        ],
      },
    }),
  });
  assert.equal(draft.response.status, 201);
  createdReleaseNoteIds.push(draft.body.id);

  const published = await request(`/admin/release-notes/${draft.body.id}/publish`, {
    method: "POST",
    headers: adminHeaders(),
  });
  assert.equal(published.response.status, 200);

  const notes = await request("/release-notes?limit=100");
  const publicNote = notes.body.data.find((note) => note.id === draft.body.id);
  assert.deepEqual(publicNote.images, [{ id: image.id, url: `http://cdn.example/storage/${image.key}` }]);
  await assert.rejects(() => assertAssetCanBeDeleted(image.id), /Referenced assets cannot be deleted/);
});
