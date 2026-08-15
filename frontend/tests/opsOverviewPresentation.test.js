import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  formatOpsAuditAction,
  getOpsOverviewStatus,
} from "../src/admin/opsOverviewPresentation.js";

describe("ops overview presentation", () => {
  it("prioritizes incomplete data over issue severity", () => {
    assert.equal(getOpsOverviewStatus({ errors: [{ area: "Assets" }], issues: [{ severity: "critical" }] }), "partial");
  });

  it("distinguishes critical, attention, and healthy states", () => {
    assert.equal(getOpsOverviewStatus({ errors: [], issues: [{ severity: "critical" }] }), "critical");
    assert.equal(getOpsOverviewStatus({ errors: [], issues: [{ severity: "warning" }] }), "attention");
    assert.equal(getOpsOverviewStatus({ errors: [], issues: [{ severity: "info" }] }), "attention");
    assert.equal(getOpsOverviewStatus({ errors: [], issues: [] }), "healthy");
  });

  it("localizes known audit actions and preserves the technical code as fallback", () => {
    const calls = [];
    const t = (key, options) => {
      calls.push({ key, options });
      return key === "opsOverview.auditActions.auth_login" ? "Người dùng đăng nhập" : options.defaultValue;
    };

    assert.equal(formatOpsAuditAction(t, "auth.login"), "Người dùng đăng nhập");
    assert.deepEqual(calls[0], {
      key: "opsOverview.auditActions.auth_login",
      options: { defaultValue: "auth.login" },
    });
    assert.equal(formatOpsAuditAction(t, "custom.action"), "custom.action");
    assert.equal(formatOpsAuditAction(t, null), null);
  });
});
