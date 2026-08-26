import assert from "node:assert/strict";
import test from "node:test";
import { mergeProductModelAssetPages } from "../src/admin/productModelAssetCatalog.js";

test("product model catalog keeps the current model when it falls outside the first page", () => {
  const firstPage = [{ id: "newer-model", key: "models/newer.glb" }];
  const currentModelPage = [{ id: "older-model", key: "models/product.glb" }];

  assert.deepEqual(
    mergeProductModelAssetPages(firstPage, currentModelPage),
    [...firstPage, ...currentModelPage],
  );
});

test("product model catalog de-duplicates the current model already in the first page", () => {
  const firstPage = [{ id: "model", key: "models/product.glb" }];
  const currentModelPage = [{ id: "model", key: "models/product.glb" }];

  assert.deepEqual(mergeProductModelAssetPages(firstPage, currentModelPage), firstPage);
});
