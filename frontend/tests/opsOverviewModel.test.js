import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildActivityPulse,
  buildActivityDigest,
  buildAssetHealth,
  buildIssueDigest,
  buildOpsOverview,
  buildPublishReadiness,
  classifyAssetIssues,
  classifyAssetTriageIssues,
  classifyProductIssues,
  classifyShowroomIssues,
  formatBytes,
  selectVisualAssets,
  sortIssuesBySeverityAndDate,
  normalizeOpsOverviewView,
} from "../src/admin/opsOverviewModel.js";

const NOW = new Date("2026-07-01T12:00:00.000Z");

describe("ops overview model", () => {
  it("normalizes dashboard view query values to attention", () => {
    assert.equal(normalizeOpsOverviewView("assets"), "assets");
    assert.equal(normalizeOpsOverviewView("not-a-view"), "attention");
    assert.equal(normalizeOpsOverviewView(null), "attention");
  });

  it("groups issue digest by severity, area, and problem with concise examples", () => {
    const digest = buildIssueDigest([
      { id: "one", severity: "warning", area: "Asset", problemKey: "modelSize", item: "A", timestamp: "2026-07-01T09:00:00.000Z" },
      { id: "two", severity: "critical", area: "Product", problemKey: "publishedModelNotReady", item: "B", timestamp: "2026-07-01T08:00:00.000Z" },
      { id: "three", severity: "warning", area: "Asset", problemKey: "modelSize", item: "C", timestamp: "2026-07-01T11:00:00.000Z" },
      { id: "four", severity: "warning", area: "Asset", problemKey: "modelSize", item: "D", timestamp: "2026-07-01T10:00:00.000Z" },
    ]);

    assert.deepEqual(digest.severity, { critical: 1, warning: 3, info: 0 });
    assert.equal(digest.groups[0].severity, "critical");
    assert.equal(digest.groups[1].count, 3);
    assert.deepEqual(digest.groups[1].examples, ["C", "D"]);
    assert.equal(digest.groups[1].latestTimestamp, "2026-07-01T11:00:00.000Z");
  });

  it("summarizes loaded activity without treating missing actors as one actor", () => {
    assert.deepEqual(buildActivityDigest([
      { success: true, actor: "admin" },
      { success: false, actor: "admin" },
      { success: true, actor: "editor" },
      { success: true },
    ]), { total: 4, successes: 3, failures: 1, uniqueActors: 2 });
  });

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

  it("builds a seven-day activity pulse from real audit timestamps", () => {
    const pulse = buildActivityPulse([
      { id: "success-1", success: true, timestamp: "2026-06-29T08:00:00.000Z" },
      { id: "failure-1", success: false, timestamp: "2026-06-29T09:00:00.000Z" },
      { id: "success-2", success: true, createdAt: "2026-07-01T10:00:00.000Z" },
      { id: "outside-window", success: true, timestamp: "2026-06-20T10:00:00.000Z" },
    ], { now: NOW, days: 7 });

    assert.equal(pulse.days.length, 7);
    assert.deepEqual(pulse.days.at(-3), {
      date: "2026-06-29",
      timestamp: "2026-06-29T12:00:00.000Z",
      successes: 1,
      failures: 1,
      total: 2,
    });
    assert.equal(pulse.successes, 2);
    assert.equal(pulse.failures, 1);
    assert.equal(pulse.total, 3);
    assert.equal(pulse.maxDailyTotal, 2);
  });

  it("calculates publish readiness from active product and showroom states", () => {
    const readiness = buildPublishReadiness({
      products: { published: 7, draft: 2, archived: 9 },
      showrooms: { published: 2, draft: 0, unlisted: 1, archived: 4 },
    });

    assert.deepEqual(readiness, {
      score: 75,
      ready: 9,
      total: 12,
      remaining: 3,
      tone: "attention",
    });
    assert.equal(buildPublishReadiness({ products: {}, showrooms: {} }).score, null);
  });

  it("prioritizes real previews and keeps honest fallbacks for the visual shelf", () => {
    const selected = selectVisualAssets([
      { id: "old", kind: "MODEL", key: "models/old.glb", updatedAt: "2026-06-01T00:00:00.000Z", previewImage: { publicUrl: "https://assets.example/old.png" } },
      { id: "none", kind: "MODEL", key: "models/no-preview.glb", updatedAt: "2026-07-01T00:00:00.000Z", previewImage: null },
      { id: "new", kind: "HDR", key: "environments/new.hdr", updatedAt: "2026-06-30T00:00:00.000Z", previewImage: { url: "https://assets.example/new.png" } },
    ]);

    assert.deepEqual(selected.map((asset) => asset.id), ["new", "old", "none"]);
    assert.equal(selected[0].previewUrl, "https://assets.example/new.png");
    assert.equal(selected[2].previewUrl, null);
    assert.equal(selectVisualAssets([{ id: "none", previewImage: null }]).length, 1);
  });

  it("sorts issues by severity before recency", () => {
    const sorted = sortIssuesBySeverityAndDate([
      { id: "info-new", severity: "info", timestamp: "2026-07-01T12:00:00.000Z" },
      { id: "warning-old", severity: "warning", timestamp: "2026-06-01T12:00:00.000Z" },
      { id: "critical-old", severity: "critical", timestamp: "2026-06-01T12:00:00.000Z" },
    ]);

    assert.deepEqual(sorted.map((issue) => issue.id), ["critical-old", "warning-old", "info-new"]);
  });

  it("buildAssetHealth prefers server-side triage totals/items over client-computed ones", () => {
    // No previewImage/previewImageAssetId, so the client-side fallback would
    // count this as a missing preview too (1) — triage's own total (42) must
    // still win, since it reflects the whole catalog, not just this page.
    const assets = [{ id: "a1", kind: "MODEL", status: "READY", sizeBytes: 1 }];
    const triage = {
      missingPreviews: { total: 42, items: [] },
      failedPreviews: { total: 7, items: [] },
      largeAssets: { total: 3, items: [{ id: "beyond-page-1", kind: "MODEL", sizeBytes: 99 * 1024 * 1024 }] },
    };

    const withoutTriage = buildAssetHealth(assets);
    assert.equal(withoutTriage.missingPreviews, 1);
    assert.deepEqual(withoutTriage.largeAssets, []);

    const withTriage = buildAssetHealth(assets, triage);
    assert.equal(withTriage.missingPreviews, 42);
    assert.equal(withTriage.failedPreviews, 7);
    assert.deepEqual(withTriage.largeAssets.map((a) => a.id), ["beyond-page-1"]);
  });

  it("classifyAssetTriageIssues turns each triage bucket into issue rows beyond the client-visible page", () => {
    const triage = {
      invalidOrMissing: { items: [
        { id: "missing-1", kind: "MODEL", key: "models/m.glb", status: "MISSING", updatedAt: "2026-07-01T11:00:00.000Z" },
        { id: "invalid-1", kind: "MODEL", key: "models/i.glb", status: "INVALID", updatedAt: "2026-07-01T11:00:00.000Z" },
      ] },
      stalePending: { items: [{ id: "pending-1", kind: "MODEL", key: "models/p.glb", status: "PENDING", updatedAt: "2026-07-01T11:00:00.000Z" }] },
      missingPreviews: { items: [{ id: "no-preview-1", kind: "MODEL", key: "models/np.glb", status: "READY", updatedAt: "2026-07-01T11:00:00.000Z" }] },
      failedPreviews: { items: [{ id: "failed-1", kind: "HDR", key: "environments/f.hdr", status: "READY", updatedAt: "2026-07-01T11:00:00.000Z" }] },
      largeAssets: { items: [{ id: "large-1", kind: "HDR", key: "environments/l.hdr", sizeBytes: 20 * 1024 * 1024, updatedAt: "2026-07-01T11:00:00.000Z" }] },
    };

    const issues = classifyAssetTriageIssues(triage, NOW);
    assert.equal(issues.length, 6);
    assert.ok(issues.find((i) => i.id === "asset-missing:missing-1" && i.severity === "critical"));
    assert.ok(issues.find((i) => i.id === "asset-invalid:invalid-1" && i.severity === "warning"));
    assert.ok(issues.find((i) => i.id === "asset-pending:pending-1"));
    assert.ok(issues.find((i) => i.id === "asset-preview-missing:no-preview-1" && i.severity === "info"));
    assert.ok(issues.find((i) => i.id === "asset-preview-failed:failed-1"));
    assert.ok(issues.find((i) => i.id === "asset-large-hdr:large-1"));
  });

  it("classifyAssetTriageIssues returns nothing when no triage data is available", () => {
    assert.deepEqual(classifyAssetTriageIssues(null), []);
  });

  it("buildOpsOverview lets a client-visible asset's richer classification win over its triage-supplemental duplicate", () => {
    const overview = buildOpsOverview({
      assets: [{
        id: "dup-1",
        key: "models/dup.glb",
        kind: "MODEL",
        status: "MISSING",
        referencedBy: [{ type: "PRODUCT_MODEL", name: "Chair" }],
        updatedAt: "2026-07-01T11:00:00.000Z",
      }],
      assetTriage: {
        invalidOrMissing: { items: [{ id: "dup-1", kind: "MODEL", key: "models/dup.glb", status: "MISSING", updatedAt: "2026-07-01T11:00:00.000Z" }] },
      },
    }, { now: NOW });

    const dupIssues = overview.issues.filter((issue) => issue.id === "asset-missing:dup-1");
    assert.equal(dupIssues.length, 1, "the same asset from both sources must dedupe to one issue");
    assert.equal(dupIssues[0].problemKey, "missingReferencedAsset", "the client's referencedBy-aware classification wins");
  });
});
