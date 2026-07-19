import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ADMIN_SIDEBAR_MODE_STORAGE_KEY,
  ADMIN_SIDEBAR_MODES,
  readAdminSidebarMode,
  writeAdminSidebarMode,
} from "../src/admin/sidebarPreference.js";

function createStorage(initialValue) {
  const values = new Map(initialValue === undefined ? [] : [[ADMIN_SIDEBAR_MODE_STORAGE_KEY, initialValue]]);
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

describe("admin sidebar mode preference", () => {
  it("defaults to the fully expanded navigation and accepts only the rail value", () => {
    assert.equal(readAdminSidebarMode(createStorage()), ADMIN_SIDEBAR_MODES.EXPANDED);
    assert.equal(readAdminSidebarMode(createStorage("unexpected")), ADMIN_SIDEBAR_MODES.EXPANDED);
    assert.equal(readAdminSidebarMode(createStorage(ADMIN_SIDEBAR_MODES.RAIL)), ADMIN_SIDEBAR_MODES.RAIL);
  });

  it("persists a valid choice without letting unavailable storage break the shell", () => {
    const storage = createStorage();
    writeAdminSidebarMode(ADMIN_SIDEBAR_MODES.RAIL, storage);
    assert.equal(readAdminSidebarMode(storage), ADMIN_SIDEBAR_MODES.RAIL);
    writeAdminSidebarMode("invalid", storage);
    assert.equal(readAdminSidebarMode(storage), ADMIN_SIDEBAR_MODES.RAIL);
    assert.doesNotThrow(() => writeAdminSidebarMode(ADMIN_SIDEBAR_MODES.RAIL, { setItem() { throw new Error("blocked"); } }));
  });
});
