export const MODEL_SIZE_WARNING_BYTES = 10 * 1024 * 1024;
export const HDR_SIZE_WARNING_BYTES = 8 * 1024 * 1024;
export const STALE_DRAFT_DAYS = 7;
export const STALE_PENDING_MINUTES = 30;
export const MANY_PLACEMENTS_WARNING = 200;
export const MANY_PLACEMENTS_CRITICAL = 500;

const STATUS_KEYS = ["DRAFT", "PUBLISHED", "UNLISTED", "ARCHIVED", "READY", "PENDING", "INVALID", "MISSING"];
const KIND_KEYS = ["MODEL", "HDR", "IMAGE", "OTHER"];
const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 };

export function buildOpsOverview(input = {}, options = {}) {
  const now = options.now ? new Date(options.now) : new Date();
  const products = input.products ?? [];
  const showrooms = input.showrooms ?? [];
  const assets = input.assets ?? [];
  const auditEvents = input.auditEvents ?? [];
  const assetTriage = input.assetTriage ?? null;

  // Client-computed issues only see the first page of assets; triage issues
  // are computed server-side over the whole tenant-scoped catalog. Client
  // issues are listed first so dedupeIssues (first-seen wins) prefers the
  // richer client classification (e.g. referencedBy-aware severity) whenever
  // the same asset appears in both.
  const issues = [
    ...assets.flatMap((asset) => classifyAssetIssues(asset, now)),
    ...products.flatMap((product) => classifyProductIssues(product, now)),
    ...showrooms.flatMap((showroom) => classifyShowroomIssues(showroom, now)),
    ...auditEvents.flatMap(classifyAuditIssues),
    ...classifyAssetTriageIssues(assetTriage, now),
  ];

  return {
    generatedAt: now.toISOString(),
    summary: {
      products: countStatuses(products, ["DRAFT", "PUBLISHED", "ARCHIVED"], input.productTotals),
      showrooms: countStatuses(showrooms, ["DRAFT", "PUBLISHED", "UNLISTED", "ARCHIVED"], input.showroomTotals),
      assets: countStatuses(assets, ["READY", "PENDING", "INVALID", "MISSING"], input.assetTotals),
      assetKinds: countKinds(assets),
      audit: {
        recentFailures: auditEvents.filter((event) => event.success === false).length,
        recentTotal: auditEvents.length,
      },
    },
    assetHealth: buildAssetHealth(assets, assetTriage),
    issues: sortIssuesBySeverityAndDate(dedupeIssues(issues)),
    recentActivity: auditEvents,
  };
}

// `problemKey`/`actionKey` index into the `opsOverview.problem`/`opsOverview.action`
// i18n groups; `area` indexes into `opsOverview.area`. This module stays
// technical (no t()) per the i18n spec's React Integration rule - translation
// happens in OpsOverviewPage.jsx at render time.
export function classifyAssetIssues(asset, now = new Date()) {
  const issues = [];
  const name = assetDisplayName(asset);
  const referenced = (asset.referencedBy?.length ?? 0) > 0;
  const ageMinutes = minutesSince(asset.updatedAt ?? asset.createdAt ?? asset.previewRequestedAt, now);
  const previewable = asset.kind === "MODEL" || asset.kind === "HDR";
  const hasPreview = Boolean(asset.previewImage?.publicUrl ?? asset.previewImage?.url ?? asset.previewImageAssetId);
  const previewFailed = asset.previewStatus === "FAILED" || Boolean(asset.previewError);

  if (asset.status === "MISSING") {
    issues.push(issue({
      id: `asset-missing:${asset.id}`,
      severity: "critical",
      area: "Asset",
      item: name,
      problemKey: referenced ? "missingReferencedAsset" : "missingAssetFile",
      actionKey: "openAsset",
      href: assetHref(asset),
      timestamp: asset.updatedAt ?? asset.createdAt,
    }));
  }

  if (asset.status === "INVALID") {
    issues.push(issue({
      id: `asset-invalid:${asset.id}`,
      severity: referenced ? "critical" : "warning",
      area: "Asset",
      item: name,
      problemKey: referenced ? "invalidReferencedAsset" : "invalidAsset",
      actionKey: "openAsset",
      href: assetHref(asset),
      timestamp: asset.lastValidatedAt ?? asset.updatedAt ?? asset.createdAt,
    }));
  }

  if (asset.status === "PENDING" && ageMinutes >= STALE_PENDING_MINUTES) {
    issues.push(issue({
      id: `asset-pending:${asset.id}`,
      severity: "warning",
      area: "Asset",
      item: name,
      problemKey: "pendingForMinutes",
      problemParams: { minutes: Math.floor(ageMinutes) },
      actionKey: "openAsset",
      href: assetHref(asset),
      timestamp: asset.updatedAt ?? asset.createdAt,
    }));
  }

  if (previewable && asset.status === "READY" && !hasPreview && !asset.previewStatus) {
    issues.push(issue({
      id: `asset-preview-missing:${asset.id}`,
      severity: "info",
      area: "Asset",
      item: name,
      problemKey: "previewImageMissing",
      actionKey: "openAsset",
      href: assetHref(asset),
      timestamp: asset.updatedAt ?? asset.createdAt,
    }));
  }

  if (previewable && previewFailed) {
    issues.push(issue({
      id: `asset-preview-failed:${asset.id}`,
      severity: "warning",
      area: "Asset",
      item: name,
      problemKey: "previewGenerationFailed",
      actionKey: "openAsset",
      href: assetHref(asset),
      timestamp: asset.previewCompletedAt ?? asset.previewRequestedAt ?? asset.updatedAt,
    }));
  }

  const size = Number(asset.sizeBytes ?? 0);
  if (asset.kind === "MODEL" && size > MODEL_SIZE_WARNING_BYTES) {
    issues.push(issue({
      id: `asset-large-model:${asset.id}`,
      severity: "warning",
      area: "Asset",
      item: name,
      problemKey: "modelSize",
      problemParams: { sizeBytes: size },
      actionKey: "openAsset",
      href: assetHref(asset),
      timestamp: asset.updatedAt ?? asset.createdAt,
    }));
  }

  if (asset.kind === "HDR" && size > HDR_SIZE_WARNING_BYTES) {
    issues.push(issue({
      id: `asset-large-hdr:${asset.id}`,
      severity: "warning",
      area: "Asset",
      item: name,
      problemKey: "hdrSize",
      problemParams: { sizeBytes: size },
      actionKey: "openAsset",
      href: assetHref(asset),
      timestamp: asset.updatedAt ?? asset.createdAt,
    }));
  }

  return issues;
}

export function classifyProductIssues(product, now = new Date()) {
  const issues = [];
  const modelStatus = product.modelAsset?.status ?? resolveLegacyModelState(product);
  const timestamp = product.updatedAt ?? product.createdAt;

  if (product.status === "PUBLISHED" && modelStatus !== "READY" && modelStatus !== "LEGACY") {
    issues.push(issue({
      id: `product-published-model:${product.id}`,
      severity: "critical",
      area: "Product",
      item: product.name ?? product.id,
      problemKey: "publishedModelNotReady",
      actionKey: "openEditor",
      href: `/admin/products/${encodeURIComponent(product.id)}/editor`,
      timestamp,
    }));
  }

  if (product.status === "DRAFT" && ["INVALID", "MISSING", "UNLINKED"].includes(modelStatus)) {
    issues.push(issue({
      id: `product-draft-model:${product.id}`,
      severity: "warning",
      area: "Product",
      item: product.name ?? product.id,
      problemKey: "draftModelState",
      problemParams: { modelStatus },
      actionKey: "openEditor",
      href: `/admin/products/${encodeURIComponent(product.id)}/editor`,
      timestamp,
    }));
  }

  if (product.status === "DRAFT" && daysSince(timestamp, now) >= STALE_DRAFT_DAYS) {
    issues.push(issue({
      id: `product-stale-draft:${product.id}`,
      severity: "warning",
      area: "Product",
      item: product.name ?? product.id,
      problemKey: "draftInactiveForDays",
      problemParams: { days: Math.floor(daysSince(timestamp, now)) },
      actionKey: "openEditor",
      href: `/admin/products/${encodeURIComponent(product.id)}/editor`,
      timestamp,
    }));
  }

  return issues;
}

export function classifyShowroomIssues(showroom, now = new Date()) {
  const issues = [];
  const timestamp = showroom.updatedAt ?? showroom.createdAt;
  const placementCount = countShowroomPlacements(showroom);
  const draftUpdated = showroom.draft?.updatedAt ? new Date(showroom.draft.updatedAt).getTime() : null;
  const publishedAt = showroom.publishedConfig?.publishedAt ?? showroom.publishedAt;
  const publishedTime = publishedAt ? new Date(publishedAt).getTime() : null;

  if (showroom.status === "DRAFT" && daysSince(timestamp, now) >= STALE_DRAFT_DAYS) {
    issues.push(issue({
      id: `showroom-stale-draft:${showroom.id}`,
      severity: "warning",
      area: "Showroom",
      item: showroom.name ?? showroom.id,
      problemKey: "draftInactiveForDays",
      problemParams: { days: Math.floor(daysSince(timestamp, now)) },
      actionKey: "openEditor",
      href: `/admin/showrooms/${encodeURIComponent(showroom.id)}/edit`,
      timestamp,
    }));
  }

  if (["PUBLISHED", "UNLISTED"].includes(showroom.status) && draftUpdated && (!publishedTime || draftUpdated > publishedTime)) {
    issues.push(issue({
      id: `showroom-unpublished-draft:${showroom.id}`,
      severity: "info",
      area: "Showroom",
      item: showroom.name ?? showroom.id,
      problemKey: "unpublishedDraftChanges",
      actionKey: "openEditor",
      href: `/admin/showrooms/${encodeURIComponent(showroom.id)}/edit`,
      timestamp: showroom.draft.updatedAt,
    }));
  }

  if (placementCount >= MANY_PLACEMENTS_CRITICAL) {
    issues.push(issue({
      id: `showroom-placement-critical:${showroom.id}`,
      severity: "critical",
      area: "Showroom",
      item: showroom.name ?? showroom.id,
      problemKey: "placementsExceedBudget",
      problemParams: { count: placementCount },
      actionKey: "openEditor",
      href: `/admin/showrooms/${encodeURIComponent(showroom.id)}/edit`,
      timestamp,
    }));
  } else if (placementCount >= MANY_PLACEMENTS_WARNING) {
    issues.push(issue({
      id: `showroom-placement-warning:${showroom.id}`,
      severity: "warning",
      area: "Showroom",
      item: showroom.name ?? showroom.id,
      problemKey: "placementsNeedReview",
      problemParams: { count: placementCount },
      actionKey: "openEditor",
      href: `/admin/showrooms/${encodeURIComponent(showroom.id)}/edit`,
      timestamp,
    }));
  }

  return issues;
}

export function classifyAuditIssues(event) {
  if (event.success !== false) return [];
  return [issue({
    id: `audit-failure:${event.id ?? event.requestId ?? event.timestamp}`,
    severity: isHighRiskAuditAction(event.action) ? "critical" : "warning",
    area: "Audit",
    item: event.action ?? "Failed action",
    problemKey: "failedAction",
    problemParams: { targetType: event.targetType ?? "admin" },
    actionKey: "viewAudit",
    href: "/admin/audit-events?success=false",
    timestamp: event.timestamp ?? event.createdAt,
  })];
}

// `assetTriage` (optional) is the server's /admin/assets/triage response —
// { missingPreviews, failedPreviews, largeAssets }, each { total, items } —
// computed over the actor's whole catalog. When present it replaces the
// client-computed counts/lists below, which only ever saw the first page of
// assets and silently understated these numbers once a tenant passed one
// list page's worth of assets.
export function buildAssetHealth(assets = [], assetTriage = null) {
  return {
    byStatus: countStatuses(assets, ["READY", "PENDING", "INVALID", "MISSING"]),
    byKind: countKinds(assets),
    largeAssets: assetTriage?.largeAssets?.items ?? assets
      .filter((asset) => (
        (asset.kind === "MODEL" && Number(asset.sizeBytes ?? 0) > MODEL_SIZE_WARNING_BYTES) ||
        (asset.kind === "HDR" && Number(asset.sizeBytes ?? 0) > HDR_SIZE_WARNING_BYTES)
      ))
      .sort((a, b) => Number(b.sizeBytes ?? 0) - Number(a.sizeBytes ?? 0))
      .slice(0, 8),
    missingPreviews: assetTriage?.missingPreviews?.total ?? assets.filter((asset) => (
      (asset.kind === "MODEL" || asset.kind === "HDR") &&
      asset.status === "READY" &&
      !asset.previewImage?.publicUrl &&
      !asset.previewImageAssetId
    )).length,
    failedPreviews: assetTriage?.failedPreviews?.total ?? assets.filter((asset) => asset.previewStatus === "FAILED" || asset.previewError).length,
  };
}

// Supplemental issue rows sourced from server-side triage, covering assets
// beyond the first list page that classifyAssetIssues (client-side, page-1
// only) can never see. Severity here is simpler than classifyAssetIssues'
// (no referencedBy distinction — that needs a relational query per asset,
// disproportionate for a bounded dashboard widget) so dedupeIssues is relied
// on to prefer the richer client-computed version for any asset both see.
export function classifyAssetTriageIssues(assetTriage, now = new Date()) {
  if (!assetTriage) return [];
  const issues = [];

  for (const asset of assetTriage.invalidOrMissing?.items ?? []) {
    const name = assetDisplayName(asset);
    issues.push(asset.status === "MISSING"
      ? issue({ id: `asset-missing:${asset.id}`, severity: "critical", area: "Asset", item: name, problemKey: "missingAssetFile", actionKey: "openAsset", href: assetHref(asset), timestamp: asset.updatedAt })
      : issue({ id: `asset-invalid:${asset.id}`, severity: "warning", area: "Asset", item: name, problemKey: "invalidAsset", actionKey: "openAsset", href: assetHref(asset), timestamp: asset.updatedAt }));
  }

  for (const asset of assetTriage.stalePending?.items ?? []) {
    issues.push(issue({
      id: `asset-pending:${asset.id}`,
      severity: "warning",
      area: "Asset",
      item: assetDisplayName(asset),
      problemKey: "pendingForMinutes",
      problemParams: { minutes: Math.floor(minutesSince(asset.updatedAt, now)) },
      actionKey: "openAsset",
      href: assetHref(asset),
      timestamp: asset.updatedAt,
    }));
  }

  for (const asset of assetTriage.missingPreviews?.items ?? []) {
    issues.push(issue({
      id: `asset-preview-missing:${asset.id}`,
      severity: "info",
      area: "Asset",
      item: assetDisplayName(asset),
      problemKey: "previewImageMissing",
      actionKey: "openAsset",
      href: assetHref(asset),
      timestamp: asset.updatedAt,
    }));
  }

  for (const asset of assetTriage.failedPreviews?.items ?? []) {
    issues.push(issue({
      id: `asset-preview-failed:${asset.id}`,
      severity: "warning",
      area: "Asset",
      item: assetDisplayName(asset),
      problemKey: "previewGenerationFailed",
      actionKey: "openAsset",
      href: assetHref(asset),
      timestamp: asset.updatedAt,
    }));
  }

  for (const asset of assetTriage.largeAssets?.items ?? []) {
    const isHdr = asset.kind === "HDR";
    issues.push(issue({
      id: isHdr ? `asset-large-hdr:${asset.id}` : `asset-large-model:${asset.id}`,
      severity: "warning",
      area: "Asset",
      item: assetDisplayName(asset),
      problemKey: isHdr ? "hdrSize" : "modelSize",
      problemParams: { sizeBytes: Number(asset.sizeBytes ?? 0) },
      actionKey: "openAsset",
      href: assetHref(asset),
      timestamp: asset.updatedAt,
    }));
  }

  return issues;
}

export function sortIssuesBySeverityAndDate(issues = []) {
  return [...issues].sort((a, b) => {
    const severityDiff = (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9);
    if (severityDiff !== 0) return severityDiff;
    return timestampValue(b.timestamp) - timestampValue(a.timestamp);
  });
}

export function formatBytes(value, language) {
  const bytes = Number(value ?? 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return `${(0).toLocaleString(language)} B`;
  const units = ["B", "KB", "MB", "GB"];
  let size = bytes;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  const precision = size >= 10 || index === 0 ? 0 : 1;
  return `${size.toLocaleString(language, { minimumFractionDigits: precision, maximumFractionDigits: precision })} ${units[index]}`;
}

export function formatRelativeTime(t, value, now = new Date()) {
  if (!value) return t("opsOverview.relativeTime.notAvailable");
  const diffMs = new Date(now).getTime() - new Date(value).getTime();
  if (!Number.isFinite(diffMs)) return t("opsOverview.relativeTime.notAvailable");
  const minutes = Math.max(0, Math.floor(diffMs / 60_000));
  if (minutes < 1) return t("opsOverview.relativeTime.justNow");
  if (minutes < 60) return t("opsOverview.relativeTime.minutesAgo", { minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("opsOverview.relativeTime.hoursAgo", { hours });
  const days = Math.floor(hours / 24);
  return t("opsOverview.relativeTime.daysAgo", { days });
}

function countStatuses(items = [], keys = STATUS_KEYS, overrides = null) {
  const counts = Object.fromEntries(keys.map((key) => [key.toLowerCase(), 0]));
  for (const item of items) {
    const key = String(item.status ?? "").toLowerCase();
    if (key in counts) counts[key] += 1;
  }
  if (overrides) {
    for (const [key, value] of Object.entries(overrides)) {
      if (key in counts) counts[key] = Number(value ?? 0);
    }
  }
  counts.total = overrides?.total ?? items.length;
  return counts;
}

function countKinds(assets = []) {
  const counts = Object.fromEntries(KIND_KEYS.map((key) => [key.toLowerCase(), 0]));
  for (const asset of assets) {
    const key = String(asset.kind ?? "OTHER").toLowerCase();
    if (key in counts) counts[key] += 1;
  }
  counts.total = assets.length;
  return counts;
}

function issue({ id, severity, area, item, problemKey, problemParams, actionKey, href, timestamp }) {
  return { id, severity, area, item, problemKey, problemParams: problemParams ?? {}, actionKey, href, timestamp: timestamp ?? null };
}

function dedupeIssues(issues) {
  const seen = new Set();
  return issues.filter((entry) => {
    if (seen.has(entry.id)) return false;
    seen.add(entry.id);
    return true;
  });
}

function assetDisplayName(asset) {
  return asset.metadata?.name || asset.name || asset.key || asset.id || "Asset";
}

function assetHref(asset) {
  return asset.id ? `/admin/assets/${encodeURIComponent(asset.id)}/edit` : "/admin/assets";
}

function resolveLegacyModelState(product) {
  if (product.modelKey || product.modelUrl) return "LEGACY";
  return "UNLINKED";
}

function countShowroomPlacements(showroom) {
  const draftPlacements = showroom.draft?.configSnapshot?.placements;
  if (Array.isArray(draftPlacements)) return draftPlacements.length;
  if (Array.isArray(showroom.placements)) return showroom.placements.length;
  if (Array.isArray(showroom.products)) return showroom.products.length;
  return 0;
}

function isHighRiskAuditAction(action = "") {
  return /publish|upload|asset|validate|delete|archive/i.test(action);
}

function timestampValue(value) {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
}

function minutesSince(value, now) {
  if (!value) return 0;
  return Math.max(0, (new Date(now).getTime() - new Date(value).getTime()) / 60_000);
}

function daysSince(value, now) {
  if (!value) return 0;
  return Math.max(0, (new Date(now).getTime() - new Date(value).getTime()) / 86_400_000);
}
