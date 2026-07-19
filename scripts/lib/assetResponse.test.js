import assert from "node:assert/strict";
import test from "node:test";

import { getAssetItems } from "./assetResponse.js";

test("getAssetItems accepts the paginated admin asset response", () => {
  const response = {
    data: [{ id: "asset-1", kind: "MODEL" }],
    total: 1,
    limit: 50,
    offset: 0,
  };

  assert.deepEqual(getAssetItems(response), response.data);
});

test("getAssetItems preserves the legacy array response", () => {
  const response = [{ id: "asset-1", kind: "MODEL" }];

  assert.deepEqual(getAssetItems(response), response);
});
