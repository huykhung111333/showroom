import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  buildPublicAssetUrl,
  normalizeAssetKey,
} from "../src/lib/storage.js";

const originalPublicStorageBaseUrl = process.env.PUBLIC_STORAGE_BASE_URL;

afterEach(() => {
  process.env.PUBLIC_STORAGE_BASE_URL = originalPublicStorageBaseUrl;
});

test("builds asset URLs without double slashes when base URL has a trailing slash", () => {
  process.env.PUBLIC_STORAGE_BASE_URL = "https://assets.example.com/storage/";

  assert.equal(
    buildPublicAssetUrl(null, "models/product.glb"),
    "https://assets.example.com/storage/models/product.glb",
  );
});

test("builds asset URLs without double slashes when asset keys contain legacy storage prefixes", () => {
  process.env.PUBLIC_STORAGE_BASE_URL = "https://assets.example.com/storage";

  assert.equal(
    buildPublicAssetUrl(null, "/storage//models//table.glb"),
    "https://assets.example.com/storage/models/table.glb",
  );
});

test("rejects dangerous asset keys", () => {
  assert.throws(() => normalizeAssetKey("../secret"), /path traversal/i);
  assert.throws(
    () => normalizeAssetKey("https://bad.example.com/file.glb"),
    /absolute URL/i,
  );
});
