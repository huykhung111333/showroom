import assert from "node:assert/strict";
import test from "node:test";
import { assetCreateSchema, assetPurposeTag, assetUpdateSchema } from "../src/validation/assetSchemas.js";

test("the Asset catalog has an explicit Product Experience room tag", () => {
  assert.equal(assetPurposeTag.parse("PRODUCT_EXPERIENCE_ROOM"), "PRODUCT_EXPERIENCE_ROOM");
  assert.deepEqual(assetCreateSchema.parse({
    key: "rooms/loft.glb",
    kind: "MODEL",
    tags: ["PRODUCT_EXPERIENCE_ROOM"],
  }).tags, ["PRODUCT_EXPERIENCE_ROOM"]);
  assert.deepEqual(assetUpdateSchema.parse({
    tags: ["PRODUCT_EXPERIENCE_ROOM"],
  }).tags, ["PRODUCT_EXPERIENCE_ROOM"]);
  assert.throws(() => assetCreateSchema.parse({
    key: "images/not-a-room.png",
    kind: "IMAGE",
    tags: ["PRODUCT_EXPERIENCE_ROOM"],
  }));
});
