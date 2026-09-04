import assert from "node:assert/strict";
import test from "node:test";

import { getEnvironmentItems } from "./environmentResponse.js";

test("getEnvironmentItems accepts the legacy unpaginated array response", () => {
  const response = [{ id: "environment-1", isDefault: true }];

  assert.deepEqual(getEnvironmentItems(response), response);
});

test("getEnvironmentItems accepts the paginated environment response", () => {
  const response = {
    data: [{ id: "environment-1", isDefault: true }],
    total: 1,
    limit: 50,
    offset: 0,
  };

  assert.deepEqual(getEnvironmentItems(response), response.data);
});

test("getEnvironmentItems rejects an unsupported response shape", () => {
  assert.equal(getEnvironmentItems({ items: [] }), null);
});
