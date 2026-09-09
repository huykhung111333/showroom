import assert from "node:assert/strict";
import { it } from "node:test";

import { createPublicCommunityApi } from "../src/public/communityPublicApi.js";

it("uses the customer authenticated by a contextual login instead of a stale anonymous cache", async () => {
  const requests = [];
  const api = createPublicCommunityApi({
    baseUrl: "https://api.example",
    authApi: {
      loadCapabilities: async () => ({ customerCommunityEnabled: true }),
      fetchMe: async () => null,
      getCsrfToken: () => "csrf-token",
    },
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return new Response(JSON.stringify({ id: "review-1" }), { status: 201, headers: { "Content-Type": "application/json" } });
    },
  });

  assert.equal((await api.getAvailability()).customer, null);
  api.setCustomer({ user: { id: "customer-1", accountType: "CUSTOMER" } });
  await api.create("reviews", "chair", { rating: 5, body: "Great" });
  assert.equal(requests[0].options.method, "POST");
  assert.equal(requests[0].options.headers["X-CSRF-Token"], "csrf-token");
});
