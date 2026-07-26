import assert from "node:assert/strict";
import test from "node:test";
import { withRetryCacheBuster } from "../src/scene-preparation/resourceRetryUrl.js";

test("attempt 0 (no retry yet) returns the URL unchanged", () => {
  assert.equal(withRetryCacheBuster("https://cdn.example/model.glb", 0), "https://cdn.example/model.glb");
});

test("a retry appends a query param so the URL is distinct from the original", () => {
  const busted = withRetryCacheBuster("https://cdn.example/model.glb", 1);
  assert.notEqual(busted, "https://cdn.example/model.glb");
  assert.match(busted, /^https:\/\/cdn\.example\/model\.glb\?__retry=1$/);
});

test("appends with & when the URL already has a query string", () => {
  const busted = withRetryCacheBuster("https://cdn.example/model.glb?v=2", 1);
  assert.equal(busted, "https://cdn.example/model.glb?v=2&__retry=1");
});

test("different attempts produce different URLs, so a stale in-flight request from an earlier attempt can never be mistaken for the current one", () => {
  const first = withRetryCacheBuster("https://cdn.example/model.glb", 1);
  const second = withRetryCacheBuster("https://cdn.example/model.glb", 2);
  assert.notEqual(first, second);
});

test("null/undefined url passes through unchanged", () => {
  assert.equal(withRetryCacheBuster(null, 1), null);
  assert.equal(withRetryCacheBuster(undefined, 1), undefined);
});
