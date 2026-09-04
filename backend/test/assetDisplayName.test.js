import assert from "node:assert/strict";
import test from "node:test";
import { missingAssetDisplayName, previewDisplayName } from "../src/lib/assetDisplayName.js";

test("display-name backfill prefers the recorded upload name and labels generated previews from their source", () => {
  assert.equal(missingAssetDisplayName({ key: "models/chair-2a7f5c8d-1b2c-4d5e-8f90-123456789abc.glb", uploadSession: { name: "Ghế thư giãn", filename: "chair.glb" } }), "Ghế thư giãn");
  assert.equal(previewDisplayName({ key: "models/chair-2a7f5c8d-1b2c-4d5e-8f90-123456789abc.glb", metadata: { name: "Ghế thư giãn" } }), "Xem trước — Ghế thư giãn");
  assert.equal(missingAssetDisplayName({ key: "public/previews/v3/hash.webp", previewOutputJobs: [{ sourceAsset: { key: "models/chair.glb", metadata: { name: "Ghế thư giãn" } } }] }), "Xem trước — Ghế thư giãn");
});
