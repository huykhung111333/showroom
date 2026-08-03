import assert from "node:assert/strict";
import test from "node:test";

import {
  readProductPlacementId,
  updateProductPlacementUrl,
} from "../src/showroom-v2/viewerUrlState.js";

test("viewer product deep links preserve unrelated query parameters and hashes", () => {
  const next = updateProductPlacementUrl(
    "https://example.com/showrooms/demo/enter?preview=token#room",
    "placement 1",
  );

  assert.equal(next, "/showrooms/demo/enter?preview=token&product=placement+1#room");
  assert.equal(readProductPlacementId(`https://example.com${next}`), "placement 1");
});

test("closing a product removes only the product deep-link parameter", () => {
  const next = updateProductPlacementUrl(
    "https://example.com/showrooms/demo/enter?product=p1&preview=token#room",
    null,
  );

  assert.equal(next, "/showrooms/demo/enter?preview=token#room");
  assert.equal(readProductPlacementId(`https://example.com${next}`), null);
});

test("empty product parameters are treated as absent", () => {
  assert.equal(readProductPlacementId("https://example.com/showrooms/demo/enter?product="), null);
});
