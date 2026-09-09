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
    assert.deepEqual(await api.loadFavoriteState("PRODUCT", "product-1"), { status: "disabled", available: false, favorite: false });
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
    assert.deepEqual(await api.loadFavoriteState("SHOWROOM", "target-101"), { status: "ready", available: true, favorite: true });
    await api.setFavorite("SHOWROOM", "target-101", true);
    await api.setFavorite("SHOWROOM", "target-101", false);
    assert.deepEqual(calls.slice(-2).map(({ options }) => options.method), ["PUT", "DELETE"]);
    assert.ok(calls.slice(-2).every(({ options }) => options.headers["X-CSRF-Token"] === "csrf-library"));
  });

  it("records recent views only for signed-in customers when history is enabled", async () => {
    const calls = [];
    const api = createAccountLibraryApi({
      baseUrl: "https://api.example",
      authApi: {
        loadCapabilities: async () => ({ accountHistoryEnabled: true }),
        fetchMe: async () => ({ user: { accountType: "CUSTOMER" } }),
        getCsrfToken: () => "csrf-history",
      },
      fetchImpl: async (url, options) => {
        calls.push({ url, options });
        return new Response(null, { status: 204 });
      },
    });

    assert.equal(await api.recordRecentView("PRODUCT", "product/1"), true);
    assert.equal(calls[0].url, "https://api.example/api/account/recently-viewed/products/product%2F1");
    assert.equal(calls[0].options.method, "PUT");
    assert.equal(calls[0].options.headers["X-CSRF-Token"], "csrf-history");

    const unavailable = createAccountLibraryApi({
      baseUrl: "https://api.example",
      authApi: {
        loadCapabilities: async () => ({ accountHistoryEnabled: false }),
        getCsrfToken: () => null,
      },
      fetchImpl: async () => { throw new Error("must not write history"); },
    });
    assert.equal(await unavailable.recordRecentView("SHOWROOM", "showroom-1"), false);
  });

  it("does not probe customer auth while recording an anonymous public view", async () => {
    let authReads = 0;
    const api = createAccountLibraryApi({
      baseUrl: "https://api.example",
      authApi: {
        loadCapabilities: async () => ({ accountHistoryEnabled: true }),
        hasCustomerSessionHint: () => false,
        fetchMe: async () => { authReads += 1; return null; },
        getCsrfToken: () => null,
      },
      fetchImpl: async () => { throw new Error("must not access account history"); },
    });

    assert.equal(await api.recordRecentView("PRODUCT", "product-1"), false);
    assert.equal(authReads, 0);
  });

  it("reads the public capability but does not probe customer auth for an anonymous favorite", async () => {
    let capabilityReads = 0;
    let authReads = 0;
    const api = createAccountLibraryApi({
      baseUrl: "https://api.example",
      authApi: {
        hasCustomerSessionHint: () => false,
        loadCapabilities: async () => { capabilityReads += 1; return { accountLibraryEnabled: true }; },
        fetchMe: async () => { authReads += 1; return null; },
        getCsrfToken: () => null,
      },
      fetchImpl: async () => { throw new Error("must not access account favorites"); },
    });

    assert.deepEqual(await api.loadFavoriteState("PRODUCT", "product-1"), {
      status: "guest",
      available: false,
      favorite: false,
    });
    assert.equal(capabilityReads, 1);
    assert.equal(authReads, 0);
  });

  it("lists filtered library pages and clears history with CSRF", async () => {
    const calls = [];
    const api = createAccountLibraryApi({
      baseUrl: "https://api.example",
      authApi: { getCsrfToken: () => "csrf-library" },
      fetchImpl: async (url, options) => {
        calls.push({ url, options });
        return options.method === "DELETE"
          ? new Response(null, { status: 204 })
          : jsonResponse({ data: [], pagination: { limit: 12, offset: 12, total: 24 } });
      },
    });

    await api.listFavorites({ targetType: "PRODUCT", limit: 12, offset: 12 });
    await api.listRecentlyViewed({ targetType: "SHOWROOM", limit: 12, offset: 0 });
    await api.clearRecentlyViewed();

    assert.equal(calls[0].url, "https://api.example/api/account/favorites?targetType=PRODUCT&limit=12&offset=12");
    assert.equal(calls[1].url, "https://api.example/api/account/recently-viewed?targetType=SHOWROOM&limit=12&offset=0");
    assert.equal(calls[2].options.method, "DELETE");
    assert.equal(calls[2].options.headers["X-CSRF-Token"], "csrf-library");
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

it("records product and showroom history only after their public views load", () => {
  const productViewer = readFileSync(new URL("../src/viewer/ProductViewerExperience.jsx", import.meta.url), "utf8");
  const showroomViewer = readFileSync(new URL("../src/showroom-v2/viewer/ShowroomV2Viewer.jsx", import.meta.url), "utf8");
  assert.match(productViewer, /modelReady[\s\S]*recordRecentView\("PRODUCT"/);
  assert.match(productViewer, /modelLoadError/);
  assert.match(showroomViewer, /loadState\.error[\s\S]*recordRecentView\("SHOWROOM"/);
  assert.match(showroomViewer, /\.catch\(\(\) => \{\}\)/);
});

function jsonResponse(body) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}
