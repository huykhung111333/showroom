import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { visibleNavItems } from "../src/admin/accountNav.js";

const NAV = [
  { labelKey: "overview" },
  { labelKey: "organizations", anyPermission: ["system.organizations.manage"] },
  { labelKey: "users", anyPermission: ["system.users.manage", "org.users.manage"] },
];

describe("visibleNavItems", () => {
  it("always keeps items without a permission requirement", () => {
    const labels = visibleNavItems(NAV, []).map((i) => i.labelKey);
    assert.deepEqual(labels, ["overview"]);
  });

  it("shows an item when the actor has any of its permissions", () => {
    const labels = visibleNavItems(NAV, ["org.users.manage"]).map((i) => i.labelKey);
    assert.deepEqual(labels, ["overview", "users"]);
  });

  it("shows every gated item for a full system admin", () => {
    const labels = visibleNavItems(NAV, [
      "system.organizations.manage",
      "system.users.manage",
    ]).map((i) => i.labelKey);
    assert.deepEqual(labels, ["overview", "organizations", "users"]);
  });
});
