import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { createAccountLibraryApi } from "../src/account/accountLibraryApi.js";

describe("public favorite account client", () => {
  it("stays unavailable for anonymous/disabled browsing without a library write", async () => {
    let writes = 0;
    const api = createAccountLibraryApi({
      baseUrl: "https://api.example",
      authApi: { loadCapabilities: async () => ({ accountLibraryEnabled: false }), getCsrfToken: () => null },
      fetchImpl: async () => { writes += 1; throw new Error("must not fetch library"); },
    });
    assert.deepEqual(await api.loadFavoriteState("PRODUCT", "product-1"), { available: false, favorite: false });
    assert.equal(writes, 0);
  });

  it("finds state across stable pages and sends idempotent CSRF mutations", async () => {
    const calls = [];
    const authApi = {
      loadCapabilities: async () => ({ accountLibraryEnabled: true }),
      fetchMe: async () => ({ user: { accountType: "CUSTOMER" } }),
      getCsrfToken: () => "csrf-library",
    };
    const api = createAccountLibraryApi({
      baseUrl: "https://api.example",
      authApi,
      fetchImpl: async (url, options) => {
        calls.push({ url, options });
        if (options.method === "PUT" || options.method === "DELETE") return new Response(null, { status: 204 });
        const offset = Number(new URL(url).searchParams.get("offset"));
        return jsonResponse({ data: offset ? [{ targetId: "target-101" }] : [], pagination: { limit: 100, offset, total: 101 } });
      },
    });
    assert.deepEqual(await api.loadFavoriteState("SHOWROOM", "target-101"), { available: true, favorite: true });
    await api.setFavorite("SHOWROOM", "target-101", true);
    await api.setFavorite("SHOWROOM", "target-101", false);
    assert.deepEqual(calls.slice(-2).map(({ options }) => options.method), ["PUT", "DELETE"]);
    assert.ok(calls.slice(-2).every(({ options }) => options.headers["X-CSRF-Token"] === "csrf-library"));
  });
});

it("integrates a failure-isolated favorite control into both public details", () => {
  const action = readFileSync(new URL("../src/public/components/FavoriteAction.jsx", import.meta.url), "utf8");
  const product = readFileSync(new URL("../src/public/ProductDetailPage.jsx", import.meta.url), "utf8");
  const showroom = readFileSync(new URL("../src/public/ShowroomDetailPage.jsx", import.meta.url), "utf8");
  assert.match(action, /catch/);
  assert.match(action, /role="alert"/);
  assert.match(product, /targetType="PRODUCT"/);
  assert.match(showroom, /targetType="SHOWROOM"/);
});

function jsonResponse(body) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}
