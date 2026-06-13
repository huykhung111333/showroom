import assert from "node:assert/strict";
import test from "node:test";
import { handleRequest, parsePublicAssetKey } from "../src/index.js";

test("serves a public asset with cache, CORS, and metadata headers", async () => {
  const bucket = createBucket({
    "models/product.glb": createObject("glTF", {
      contentType: "model/gltf-binary",
      etag: '"asset-etag"',
    }),
  });

  const response = await handleRequest(
    new Request("https://assets.example/models/product.glb"),
    { ASSET_BUCKET: bucket },
  );

  assert.equal(response.status, 200);
  assert.equal(await response.text(), "glTF");
  assert.equal(response.headers.get("content-type"), "model/gltf-binary");
  assert.equal(response.headers.get("etag"), '"asset-etag"');
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.match(response.headers.get("cache-control"), /max-age=3600/);
  assert.deepEqual(bucket.requests, [{ key: "models/product.glb", options: "GET" }]);
});

test("supports HEAD and Range responses", async () => {
  const bucket = createBucket({
    "models/product.glb": createObject("glTF", {
      range: { offset: 1, length: 2 },
      size: 4,
    }),
  });

  const response = await handleRequest(
    new Request("https://assets.example/models/product.glb", {
      method: "HEAD",
      headers: { Range: "bytes=1-2" },
    }),
    { ASSET_BUCKET: bucket },
  );

  assert.equal(response.status, 206);
  assert.equal(response.headers.get("content-range"), "bytes 1-2/4");
  assert.equal(response.headers.get("content-length"), "2");
  assert.equal(await response.text(), "");
});

test("blocks staged uploads and write methods without reading the bucket", async () => {
  const bucket = createBucket({
    "uploads/private.glb": createObject("private"),
  });

  const blocked = await handleRequest(
    new Request("https://assets.example/uploads/private.glb"),
    { ASSET_BUCKET: bucket },
  );
  const write = await handleRequest(
    new Request("https://assets.example/models/product.glb", { method: "PUT" }),
    { ASSET_BUCKET: bucket },
  );

  assert.equal(blocked.status, 404);
  assert.equal(write.status, 405);
  assert.equal(bucket.requests.length, 0);
});

test("returns safe health, preflight, missing, and invalid-path responses", async () => {
  const bucket = createBucket({});

  const health = await handleRequest(new Request("https://assets.example/healthz"), {
    ASSET_BUCKET: bucket,
  });
  const preflight = await handleRequest(
    new Request("https://assets.example/models/product.glb", { method: "OPTIONS" }),
    { ASSET_BUCKET: bucket },
  );
  const missing = await handleRequest(new Request("https://assets.example/models/missing.glb"), {
    ASSET_BUCKET: bucket,
  });
  const invalid = await handleRequest(new Request("https://assets.example/models/%5Csecret"), {
    ASSET_BUCKET: bucket,
  });

  assert.equal(health.status, 200);
  assert.equal(preflight.status, 204);
  assert.equal(missing.status, 404);
  assert.equal(invalid.status, 400);
});

test("parses safe encoded keys and rejects unsafe segments", () => {
  assert.equal(parsePublicAssetKey("/products/chair/model-v1.glb"), "products/chair/model-v1.glb");
  assert.throws(() => parsePublicAssetKey("/products/%2E%2E/private.glb"));
  assert.throws(() => parsePublicAssetKey("/products//private.glb"));
  assert.throws(() => parsePublicAssetKey("/products/model%20one.glb"));
});

function createBucket(objects) {
  return {
    requests: [],
    async get(key, options) {
      this.requests.push({ key, options: options.range.get("Range") ? "RANGE" : "GET" });
      return objects[key] ?? null;
    },
  };
}

function createObject(body, { contentType = "application/octet-stream", etag = '"etag"', range, size } = {}) {
  return {
    body,
    httpEtag: etag,
    range,
    size: size ?? body.length,
    writeHttpMetadata(headers) {
      headers.set("Content-Type", contentType);
    },
  };
}
