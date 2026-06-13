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
  assert.match(response.headers.get("cache-control"), /max-age=86400/);
  assert.deepEqual(bucket.requests, [{ key: "models/product.glb", options: "GET" }]);
});

test("supports HEAD: returns 200 with full metadata, ignores Range header", async () => {
  const bucket = createBucket({
    "models/product.glb": createObject("glTF", { size: 4 }),
  });

  const response = await handleRequest(
    new Request("https://assets.example/models/product.glb", {
      method: "HEAD",
      headers: { Range: "bytes=1-2" },
    }),
    { ASSET_BUCKET: bucket },
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-range"), null);
  assert.equal(response.headers.get("content-length"), "4");
  assert.equal(await response.text(), "");
});

test("blocks private prefixes without reading the bucket", async () => {
  const privatePaths = [
    "/uploads/file.glb",
    "/uploads",
    "/private/file.glb",
    "/private",
    "/temp/file.glb",
    "/temp",
    "/backups/file.glb",
    "/backups",
    "/showroom-assets/private/file.glb",
    "/showroom-assets/private",
  ];

  for (const path of privatePaths) {
    const bucket = createBucket({});
    const response = await handleRequest(
      new Request(`https://assets.example${path}`),
      { ASSET_BUCKET: bucket },
    );
    assert.equal(response.status, 404, `expected 404 for ${path}`);
    assert.equal(bucket.requests.length, 0, `expected no bucket reads for ${path}`);
  }
});

test("does not block look-alike public prefixes", async () => {
  // Keys that merely start with a letter sequence matching a private prefix
  // but are NOT the exact prefix or under it must still be served.
  const allowedPaths = [
    { path: "/uploadsresult/file.glb", key: "uploadsresult/file.glb" },
    { path: "/privately/file.glb",     key: "privately/file.glb"     },
    { path: "/temporary/file.glb",     key: "temporary/file.glb"     },
    { path: "/backupstorage/file.glb", key: "backupstorage/file.glb" },
    { path: "/showroom-assets/public/file.glb", key: "showroom-assets/public/file.glb" },
  ];

  for (const { path, key } of allowedPaths) {
    const bucket = createBucket({ [key]: createObject("data") });
    const response = await handleRequest(
      new Request(`https://assets.example${path}`),
      { ASSET_BUCKET: bucket },
    );
    assert.equal(response.status, 200, `expected 200 for ${path}`);
  }
});

test("blocks write methods (PUT/POST) without reading the bucket", async () => {
  const bucket = createBucket({});

  for (const method of ["PUT", "POST", "DELETE", "PATCH"]) {
    const response = await handleRequest(
      new Request("https://assets.example/models/product.glb", { method }),
      { ASSET_BUCKET: bucket },
    );
    assert.equal(response.status, 405, `expected 405 for ${method}`);
  }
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

test("applies immutable cache header for versioned asset keys", async () => {
  const versionedPaths = [
    "products/chair/model-v1.glb",
    "environments/dawn/hdr-v2.hdr",
    "public/products/p1/model/asset-v10.glb",
  ];
  const unversionedPaths = [
    "public/products/p1/model/original.glb",
    "environments/dawn/hdr/env-1k.hdr",
    "models/product.glb",
    "models/product-v1-final.glb",
    "models/product-version1.glb",
    "models/product-v1.glb.backup",
  ];

  for (const key of versionedPaths) {
    const bucket = createBucket({ [key]: createObject("data") });
    const response = await handleRequest(
      new Request(`https://assets.example/${key}`),
      { ASSET_BUCKET: bucket },
    );
    assert.match(
      response.headers.get("cache-control"),
      /immutable/,
      `expected immutable for versioned key: ${key}`,
    );
    assert.match(
      response.headers.get("cache-control"),
      /max-age=31536000/,
      `expected 1-year max-age for versioned key: ${key}`,
    );
  }

  for (const key of unversionedPaths) {
    const bucket = createBucket({ [key]: createObject("data") });
    const response = await handleRequest(
      new Request(`https://assets.example/${key}`),
      { ASSET_BUCKET: bucket },
    );
    assert.match(
      response.headers.get("cache-control"),
      /max-age=86400/,
      `expected 24h max-age for unversioned key: ${key}`,
    );
    assert.doesNotMatch(
      response.headers.get("cache-control"),
      /immutable/,
      `expected no immutable for unversioned key: ${key}`,
    );
  }
});

test("parses safe encoded keys and rejects unsafe segments", () => {
  assert.equal(parsePublicAssetKey("/products/chair/model-v1.glb"), "products/chair/model-v1.glb");
  assert.throws(() => parsePublicAssetKey("/products/%2E%2E/private.glb"));
  assert.throws(() => parsePublicAssetKey("/products//private.glb"));
  assert.throws(() => parsePublicAssetKey("/products/model%20one.glb"));
});

// Regression: R2 may set object.range even when the request had no Range header.
// Status must be decided from request intent, not from object metadata.
test("GET without Range header returns 200 even when R2 object has range property", async () => {
  const bucket = createBucket({
    "models/product.glb": createObject("glTF", { range: { offset: 0, length: 4 }, size: 4 }),
  });

  const response = await handleRequest(
    new Request("https://assets.example/models/product.glb"),
    { ASSET_BUCKET: bucket },
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-range"), null);
  assert.equal(await response.text(), "glTF");
});

test("HEAD without Range header returns 200 and no body even when R2 object has range property", async () => {
  const bucket = createBucket({
    "models/product.glb": createObject("glTF", { range: { offset: 0, length: 4 }, size: 4 }),
  });

  const response = await handleRequest(
    new Request("https://assets.example/models/product.glb", { method: "HEAD" }),
    { ASSET_BUCKET: bucket },
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-range"), null);
  assert.equal(await response.text(), "");
});

test("GET with valid Range header returns 206 Partial Content with Content-Range", async () => {
  const bucket = createBucket({
    "models/product.glb": createObject("glTF", { range: { offset: 1, length: 2 }, size: 4 }),
  });

  const response = await handleRequest(
    new Request("https://assets.example/models/product.glb", {
      headers: { Range: "bytes=1-2" },
    }),
    { ASSET_BUCKET: bucket },
  );

  assert.equal(response.status, 206);
  assert.equal(response.headers.get("content-range"), "bytes 1-2/4");
  assert.equal(response.headers.get("accept-ranges"), "bytes");
});

test("HEAD with Range header is ignored: returns 200 with full metadata and no body", async () => {
  const bucket = createBucket({
    "models/product.glb": createObject("glTF", { size: 4 }),
  });

  const response = await handleRequest(
    new Request("https://assets.example/models/product.glb", {
      method: "HEAD",
      headers: { Range: "bytes=1-2" },
    }),
    { ASSET_BUCKET: bucket },
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-range"), null);
  assert.equal(response.headers.get("content-length"), "4");
  assert.equal(await response.text(), "");
});

function createBucket(objects) {
  return {
    requests: [],
    async get(key, options) {
      this.requests.push({ key, options: options.range?.get?.("Range") ? "RANGE" : "GET" });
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
