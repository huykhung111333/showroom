import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createPublicCommunityApi } from "../src/public/communityPublicApi.js";

describe("public community API", () => {
  it("does not expose Community work while the capability remains disabled", async () => {
    let requests = 0;
    const api = createPublicCommunityApi({
      baseUrl: "https://api.example",
      authApi: { loadCapabilities: async () => ({ customerCommunityEnabled: false }) },
      fetchImpl: async () => { requests += 1; throw new Error("must not request"); },
    });

    assert.deepEqual(await api.getAvailability(), { available: false, customer: null });
    assert.equal(requests, 0);
  });

  it("lists public content and sends Customer mutations with the existing CSRF token", async () => {
    const calls = [];
    const api = createPublicCommunityApi({
      baseUrl: "https://api.example",
      authApi: {
        loadCapabilities: async () => ({ customerCommunityEnabled: true }),
        fetchMe: async () => ({ user: { accountType: "CUSTOMER" } }),
        getCsrfToken: () => "csrf-community",
      },
      fetchImpl: async (url, options = {}) => {
        calls.push({ url, options });
        return new Response(JSON.stringify(options.method === "POST" ? { id: "review-1" } : { data: [], nextCursor: null }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    });

    await api.list("reviews", "product/1", { limit: 5 });
    await api.create("reviews", "product/1", { rating: 5, body: "Useful" });
    await api.report("reviews", "review/1", "SPAM");

    assert.equal(calls[0].url, "https://api.example/api/community/products/product%2F1/reviews?limit=5");
    assert.equal(calls[1].options.method, "POST");
    assert.equal(calls[1].options.headers["X-CSRF-Token"], "csrf-community");
    assert.equal(calls[2].url, "https://api.example/api/community/reviews/review%2F1/reports");
    assert.equal(calls[2].options.headers["X-CSRF-Token"], "csrf-community");
  });
});
