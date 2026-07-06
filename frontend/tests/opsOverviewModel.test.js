import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildOpsOverview,
  classifyAssetIssues,
  classifyProductIssues,
  classifyShowroomIssues,
  formatBytes,
  sortIssuesBySeverityAndDate,
} from "../src/admin/opsOverviewModel.js";

const NOW = new Date("2026-07-01T12:00:00.000Z");

describe("ops overview model", () => {
  it("classifies referenced missing assets as critical", () => {
    const issues = classifyAssetIssues({
      id: "asset-missing",
      key: "models/missing.glb",
      kind: "MODEL",
      status: "MISSING",
      referencedBy: [{ type: "PRODUCT_MODEL", name: "Chair" }],
      updatedAt: "2026-07-01T11:00:00.000Z",
    }, NOW);

    assert.equal(issues.length, 1);
    assert.equal(issues[0].severity, "critical");
    assert.equal(issues[0].href, "/admin/assets/asset-missing/edit");
  });

  it("flags large model and HDR assets", () => {
    const modelIssues = classifyAssetIssues({
      id: "model-large",
      key: "models/large.glb",
      kind: "MODEL",
      status: "READY",
      sizeBytes: 12 * 1024 * 1024,
      previewImage: { publicUrl: "https://assets.example/model.png" },
    }, NOW);
    const hdrIssues = classifyAssetIssues({
      id: "hdr-large",
      key: "environments/large.hdr",
      kind: "HDR",
      status: "READY",
      sizeBytes: 9 * 1024 * 1024,
      previewImage: { publicUrl: "https://assets.example/hdr.png" },
    }, NOW);

    assert.ok(modelIssues.some((issue) => issue.id === "asset-large-model:model-large"));
    assert.ok(hdrIssues.some((issue) => issue.id === "asset-large-hdr:hdr-large"));
    assert.equal(formatBytes(12 * 1024 * 1024), "12 MB");
  });

  it("flags draft product model problems and stale drafts", () => {
    const issues = classifyProductIssues({
      id: "product-draft",
      name: "Draft Chair",
      status: "DRAFT",
      modelAsset: { status: "INVALID" },
      updatedAt: "2026-06-20T12:00:00.000Z",
    }, NOW);

    assert.ok(issues.some((issue) => issue.id === "product-draft-model:product-draft"));
    assert.ok(issues.some((issue) => issue.id === "product-stale-draft:product-draft"));
  });

  it("flags unpublished showroom draft changes and large placement counts", () => {
    const placements = Array.from({ length: 205 }, (_, index) => ({ id: `p-${index}` }));
    const issues = classifyShowroomIssues({
      id: "showroom-1",
      name: "Studio",
      status: "PUBLISHED",
      draft: {
        updatedAt: "2026-07-01T11:00:00.000Z",
        configSnapshot: { placements },
      },
      publishedConfig: { publishedAt: "2026-06-30T11:00:00.000Z" },
      updatedAt: "2026-07-01T10:00:00.000Z",
    }, NOW);

    assert.ok(issues.some((issue) => issue.id === "showroom-unpublished-draft:showroom-1"));
    assert.ok(issues.some((issue) => issue.id === "showroom-placement-warning:showroom-1"));
  });

  it("builds summary counts from total overrides and sorts critical first", () => {
    const overview = buildOpsOverview({
      products: [{ id: "p1", status: "DRAFT" }],
      productTotals: { total: 5, draft: 2, published: 3, archived: 0 },
      showrooms: [],
      showroomTotals: { total: 0, draft: 0, published: 0, unlisted: 0, archived: 0 },
      assets: [{
        id: "a1",
        key: "models/a.glb",
        kind: "MODEL",
        status: "MISSING",
        referencedBy: [{ type: "PRODUCT_MODEL" }],
      }],
      auditEvents: [{ id: "audit-1", action: "product.publish", success: false, timestamp: "2026-07-01T10:00:00.000Z" }],
    }, { now: NOW });

    assert.equal(overview.summary.products.total, 5);
    assert.equal(overview.summary.products.published, 3);
    assert.equal(overview.summary.audit.recentFailures, 1);
    assert.equal(overview.issues[0].severity, "critical");
  });

  it("sorts issues by severity before recency", () => {
    const sorted = sortIssuesBySeverityAndDate([
      { id: "info-new", severity: "info", timestamp: "2026-07-01T12:00:00.000Z" },
      { id: "warning-old", severity: "warning", timestamp: "2026-06-01T12:00:00.000Z" },
      { id: "critical-old", severity: "critical", timestamp: "2026-06-01T12:00:00.000Z" },
    ]);

    assert.deepEqual(sorted.map((issue) => issue.id), ["critical-old", "warning-old", "info-new"]);
  });
});
