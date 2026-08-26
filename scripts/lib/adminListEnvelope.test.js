import assert from "node:assert/strict";
import test from "node:test";
import { collectAdminListPages, readAdminListEnvelope } from "./adminListEnvelope.js";

test("reads the mandatory Admin list envelope", () => {
  const page = { data: [{ id: "one" }], total: 1, limit: 20, offset: 0 };
  assert.equal(readAdminListEnvelope(page), page);
});

test("rejects the removed unpaginated array response", () => {
  assert.throws(() => readAdminListEnvelope([{ id: "one" }]), /invalid list envelope/);
});

test("collects every page using the returned offset and total", async () => {
  const calls = [];
  const items = await collectAdminListPages(async ({ limit, offset }) => {
    calls.push({ limit, offset });
    const data = ["a", "b", "c", "d", "e"].slice(offset, offset + limit).map((id) => ({ id }));
    return { data, total: 5, limit, offset };
  }, { endpoint: "assets", limit: 2 });

  assert.deepEqual(items.map((item) => item.id), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(calls.map((call) => call.offset), [0, 2, 4]);
});
