import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyShowrooms, parseArgs } from "../scripts/showroomPreviewBackfill.js";

test("showroom preview backfill defaults to a bounded dry run and parses an explicit cursor", () => {
  assert.deepEqual(parseArgs([]), { dryRun: true, confirm: false, limit: 50, hasExplicitLimit: false, cursor: null });
  assert.deepEqual(
    parseArgs(["--execute", "--confirm", "--limit=999", "--cursor=showroom-02"]),
    { dryRun: false, confirm: true, limit: 200, hasExplicitLimit: true, cursor: "showroom-02" },
  );
});

test("showroom preview backfill reports exact skip reasons and only selects eligible published snapshots", () => {
  const report = classifyShowrooms([
    { id: "manual", thumbnailAssetId: "image-1", publishedConfig: { configSnapshot: {} } },
    { id: "gallery", thumbnailAssetId: null, publishedConfig: { configSnapshot: { gallery: [{ key: "images/manual.webp" }] } } },
    { id: "ready", thumbnailAssetId: null, publishedConfig: { configSnapshot: {} }, previewJobs: [{ status: "READY", outputImageAssetId: "image-2" }] },
    { id: "missing-snapshot", thumbnailAssetId: null, publishedConfig: null },
    { id: "eligible", thumbnailAssetId: null, publishedConfig: { configSnapshot: {} }, previewJobs: [{ status: "FAILED", outputImageAssetId: null }] },
  ]);

  assert.equal(report.eligible, 1);
  assert.deepEqual(report.skipped, {
    manualThumbnail: 1,
    gallery: 1,
    readyGenerated: 1,
    missingPublishedSnapshot: 1,
  });
  assert.deepEqual(report.candidateSample, ["eligible"]);
  assert.deepEqual(report.candidates.map((showroom) => showroom.id), ["eligible"]);
});
