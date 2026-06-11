import assert from "node:assert/strict";
import { after, before, test } from "node:test";

process.env.PUBLIC_STORAGE_BASE_URL ??= "http://cdn.example/storage";

const [{ shutdownServer, startServer }] = await Promise.all([
  import("../src/server.js"),
]);

let server;
let baseUrl;

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://localhost:${server.address().port}/api/environments`;
});

after(async () => {
  await shutdownServer(server);
});

test("returns full public HDR URLs from stored asset keys", async () => {
  const response = await fetch(baseUrl);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body[0].hdrUrl, "http://cdn.example/storage/hdr/dawn.hdr");
  assert.equal(body[1].hdrUrl, "http://cdn.example/storage/hdr/dusk.hdr");
});
