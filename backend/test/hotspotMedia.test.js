import assert from "node:assert/strict";
import { test } from "node:test";

process.env.PUBLIC_STORAGE_BASE_URL ??= "http://cdn.example/storage";

const { resolveHotspotMediaUrls } = await import("../src/lib/hotspotMedia.js");

test("resolveHotspotMediaUrls adds a public url for a hotspot with image media", () => {
  const hotspots = [
    { localId: "hs-1", action: { type: "show_panel", media: { type: "image", assetKey: "images/foo.jpg" } } },
  ];
  const [resolved] = resolveHotspotMediaUrls({}, hotspots);
  assert.equal(resolved.action.media.url, "http://cdn.example/storage/images/foo.jpg");
  assert.equal(resolved.action.media.assetKey, "images/foo.jpg");
});

test("resolveHotspotMediaUrls leaves hotspots without media untouched", () => {
  const hotspots = [{ localId: "hs-1", action: { type: "show_panel" } }];
  const [resolved] = resolveHotspotMediaUrls({}, hotspots);
  assert.equal(resolved.action.media, undefined);
});

test("resolveHotspotMediaUrls forces url to null when assetKey is empty, ignoring any client-supplied url", () => {
  const hotspots = [{ localId: "hs-1", action: { media: { type: "none", assetKey: "", url: "https://evil.example/tracker.png" } } }];
  const [resolved] = resolveHotspotMediaUrls({}, hotspots);
  assert.equal(resolved.action.media.url, null);
});

test("resolveHotspotMediaUrls does not throw and sets url null for a malformed assetKey", () => {
  const hotspots = [{ localId: "hs-1", action: { media: { type: "image", assetKey: "https://evil.example/x.jpg" } } }];
  const [resolved] = resolveHotspotMediaUrls({}, hotspots);
  assert.equal(resolved.action.media.url, null);
});

test("resolveHotspotMediaUrls does not mutate the input array or hotspots", () => {
  const hotspots = [{ localId: "hs-1", action: { media: { type: "image", assetKey: "images/foo.jpg" } } }];
  const snapshot = JSON.parse(JSON.stringify(hotspots));
  resolveHotspotMediaUrls({}, hotspots);
  assert.deepEqual(hotspots, snapshot);
});

test("resolveHotspotMediaUrls handles a non-array input safely", () => {
  assert.deepEqual(resolveHotspotMediaUrls({}, null), []);
  assert.deepEqual(resolveHotspotMediaUrls({}, undefined), []);
});
