import assert from "node:assert/strict";
import test from "node:test";
import { handleRequest, parsePublicAssetKey } from "../src/index.js";

test("serves a public asset with cache, CORS, and metadata headers", async () => {
  const bucket = createBucket({
    "products/chair/model.glb": createObject("glTF", {
      contentType: "model/gltf-binary",
      etag: '"asset-etag"',
    }),
  });

  const response = await handleRequest(
    new Request("https://assets.example/products/chair/model.glb"),
    { ASSET_BUCKET: bucket },
  );

  assert.equal(response.status, 200);
  assert.equal(await response.text(), "glTF");
  assert.equal(response.headers.get("content-type"), "model/gltf-binary");
  assert.equal(response.headers.get("etag"), '"asset-etag"');
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.match(response.headers.get("cache-control"), /max-age=86400/);
  assert.deepEqual(bucket.requests, [{ key: "products/chair/model.glb", options: "GET" }]);
});

test("supports HEAD: returns 200 with full metadata, ignores Range header", async () => {
  const bucket = createBucket({
    "products/chair/model.glb": createObject("glTF", { size: 4 }),
  });

  const response = await handleRequest(
    new Request("https://assets.example/products/chair/model.glb", {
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

test("blocks non-allowlisted prefixes without reading the bucket", async () => {
  const blockedPaths = [
    "/uploads/file.glb",
    "/private/file.glb",
    "/temp/file.glb",
    "/backups/file.glb",
    "/internal/config.json",
    "/showroom-assets/file.glb",
    "/randomprefix/file.glb",
  ];

  for (const path of blockedPaths) {
    const bucket = createBucket({});
    const response = await handleRequest(
      new Request(`https://assets.example${path}`),
      { ASSET_BUCKET: bucket },
    );
    assert.equal(response.status, 404, `expected 404 for ${path}`);
    assert.equal(bucket.requests.length, 0, `expected no bucket reads for ${path}`);
  }
});

test("serves only explicitly allowed prefixes: public/, images/, products/, hdr/, environments/, models/", async () => {
  const allowedPaths = [
    { path: "/public/logo.png",                        key: "public/logo.png"                        },
    { path: "/images/catalog/chair.webp",              key: "images/catalog/chair.webp"              },
    { path: "/products/chair/model-v1.glb",            key: "products/chair/model-v1.glb"            },
    { path: "/hdr/studio.hdr",                         key: "hdr/studio.hdr"                         },
    { path: "/public/products/binh-hoa/model.glb",     key: "public/products/binh-hoa/model.glb"     },
    { path: "/environments/soft-studio.hdr",           key: "environments/soft-studio.hdr"           },
    { path: "/environments/dusk/env-1k.hdr",           key: "environments/dusk/env-1k.hdr"           },
    { path: "/models/binh-hoa.glb",                    key: "models/binh-hoa.glb"                    },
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
      new Request("https://assets.example/products/chair/model.glb", { method }),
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
    new Request("https://assets.example/products/chair/model.glb", { method: "OPTIONS" }),
    { ASSET_BUCKET: bucket },
  );
  const missing = await handleRequest(new Request("https://assets.example/products/missing.glb"), {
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
    "hdr/env-v2.hdr",
    "public/products/p1/model/asset-v10.glb",
  ];
  const unversionedPaths = [
    "public/products/p1/model/original.glb",
    "hdr/env-1k.hdr",
    "products/product.glb",
    "products/product-v1-final.glb",
    "products/product-version1.glb",
    "products/product-v1.glb.backup",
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
    "products/chair/model.glb": createObject("glTF", { range: { offset: 0, length: 4 }, size: 4 }),
  });

  const response = await handleRequest(
    new Request("https://assets.example/products/chair/model.glb"),
    { ASSET_BUCKET: bucket },
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-range"), null);
  assert.equal(await response.text(), "glTF");
});

test("HEAD without Range header returns 200 and no body even when R2 object has range property", async () => {
  const bucket = createBucket({
    "products/chair/model.glb": createObject("glTF", { range: { offset: 0, length: 4 }, size: 4 }),
  });

  const response = await handleRequest(
    new Request("https://assets.example/products/chair/model.glb", { method: "HEAD" }),
    { ASSET_BUCKET: bucket },
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-range"), null);
  assert.equal(await response.text(), "");
});

test("GET with valid Range header returns 206 Partial Content with Content-Range", async () => {
  const bucket = createBucket({
    "products/chair/model.glb": createObject("glTF", { range: { offset: 1, length: 2 }, size: 4 }),
  });

  const response = await handleRequest(
    new Request("https://assets.example/products/chair/model.glb", {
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
    "products/chair/model.glb": createObject("glTF", { size: 4 }),
  });

  const response = await handleRequest(
    new Request("https://assets.example/products/chair/model.glb", {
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
