import assert from "node:assert/strict";
import test from "node:test";

import { hasAdminSessionHint, setAdminSessionHint } from "../src/admin/adminSessionHint.js";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

test("admin session hint follows successful login and logout state", () => {
  const storage = memoryStorage();
  assert.equal(hasAdminSessionHint(storage), false);
  setAdminSessionHint(true, storage);
  assert.equal(hasAdminSessionHint(storage), true);
  setAdminSessionHint(false, storage);
  assert.equal(hasAdminSessionHint(storage), false);
});

test("admin session hint fails closed when storage is unavailable", () => {
  const storage = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
    removeItem() { throw new Error("blocked"); },
  };
  assert.equal(hasAdminSessionHint(storage), false);
  assert.doesNotThrow(() => setAdminSessionHint(true, storage));
});
