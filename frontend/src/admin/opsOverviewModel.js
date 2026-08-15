export const MODEL_SIZE_WARNING_BYTES = 10 * 1024 * 1024;
export const HDR_SIZE_WARNING_BYTES = 8 * 1024 * 1024;
export const STALE_DRAFT_DAYS = 7;
export const STALE_PENDING_MINUTES = 30;
export const MANY_PLACEMENTS_WARNING = 200;
export const MANY_PLACEMENTS_CRITICAL = 500;

const STATUS_KEYS = ["DRAFT", "PUBLISHED", "UNLISTED", "ARCHIVED", "READY", "PENDING", "INVALID", "MISSING"];
const KIND_KEYS = ["MODEL", "HDR", "IMAGE", "OTHER"];
const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 };
export const OPS_OVERVIEW_VIEWS = ["attention", "assets", "activity", "library"];

export function normalizeOpsOverviewView(value) {
  return OPS_OVERVIEW_VIEWS.includes(value) ? value : "attention";
}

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

  const summary = {
    products: countStatuses(products, ["DRAFT", "PUBLISHED", "ARCHIVED"], input.productTotals),
    showrooms: countStatuses(showrooms, ["DRAFT", "PUBLISHED", "UNLISTED", "ARCHIVED"], input.showroomTotals),
    assets: countStatuses(assets, ["READY", "PENDING", "INVALID", "MISSING"], input.assetTotals),
    assetKinds: countKinds(assets),
    audit: {
      recentFailures: auditEvents.filter((event) => event.success === false).length,
      recentTotal: auditEvents.length,
    },
  };

  const sortedIssues = sortIssuesBySeverityAndDate(dedupeIssues(issues));
  return {
    generatedAt: now.toISOString(),
    summary,
    assetHealth: buildAssetHealth(assets, assetTriage),
    activityPulse: buildActivityPulse(auditEvents, { now }),
    publishReadiness: buildPublishReadiness(summary),
    visualAssets: selectVisualAssets(assets),
    issues: sortedIssues,
    issueDigest: buildIssueDigest(sortedIssues),
    activityDigest: buildActivityDigest(auditEvents),
    recentActivity: auditEvents,
  };
}

export function buildIssueDigest(issues = []) {
  const severity = { critical: 0, warning: 0, info: 0 };
  const areas = { Asset: 0, Product: 0, Showroom: 0, Audit: 0 };
  const grouped = new Map();

  for (const entry of issues) {
    if (severity[entry.severity] !== undefined) severity[entry.severity] += 1;
    if (areas[entry.area] !== undefined) areas[entry.area] += 1;
    const id = `${entry.severity}:${entry.area}:${entry.problemKey}`;
    const group = grouped.get(id) ?? {
      id,
      severity: entry.severity,
      area: entry.area,
      problemKey: entry.problemKey,
      count: 0,
      exampleEntries: [],
      latestTimestamp: null,
      href: entry.href,
      actionKey: entry.actionKey,
    };
    group.count += 1;
    if (entry.item && !group.exampleEntries.some((candidate) => candidate.item === entry.item)) {
      group.exampleEntries.push({ item: entry.item, timestamp: entry.timestamp });
    }
    if (timestampValue(entry.timestamp) > timestampValue(group.latestTimestamp)) {
      group.latestTimestamp = entry.timestamp ?? null;
      group.href = entry.href;
      group.actionKey = entry.actionKey;
    }
    grouped.set(id, group);
  }

  const groups = [...grouped.values()].map(({ exampleEntries, ...group }) => ({
    ...group,
    examples: exampleEntries
      .sort((left, right) => timestampValue(right.timestamp) - timestampValue(left.timestamp))
      .slice(0, 2)
      .map((entry) => entry.item),
  })).sort((left, right) => {
    const severityOrder = (SEVERITY_RANK[left.severity] ?? 99) - (SEVERITY_RANK[right.severity] ?? 99);
    if (severityOrder !== 0) return severityOrder;
    if (right.count !== left.count) return right.count - left.count;
    return timestampValue(right.latestTimestamp) - timestampValue(left.latestTimestamp);
  });

  return {
    total: issues.length,
    severity,
    areas: Object.entries(areas).map(([area, count]) => ({ area, count })),
    groups,
  };
}

export function buildActivityDigest(events = []) {
  const actorSet = new Set();
  let failures = 0;
  for (const event of events) {
    if (event.success === false) failures += 1;
    const actor = event.actor ?? event.actorEmail ?? event.actorUserId;
    if (typeof actor === "string" && actor.trim()) actorSet.add(actor.trim());
  }
  return {
    total: events.length,
    successes: events.length - failures,
    failures,
    uniqueActors: actorSet.size,
  };
}

export function buildActivityPulse(events = [], { now = new Date(), days = 7 } = {}) {
  const boundedDays = Math.max(2, Math.min(31, Number.isInteger(days) ? days : 7));
  const end = new Date(now);
  const endUtc = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  const buckets = Array.from({ length: boundedDays }, (_, index) => {
    const dayStart = endUtc - (boundedDays - 1 - index) * 86_400_000;
    const date = new Date(dayStart);
    return {
      date: date.toISOString().slice(0, 10),
      timestamp: new Date(dayStart + 12 * 60 * 60 * 1000).toISOString(),
      successes: 0,
      failures: 0,
      total: 0,
    };
  });
  const bucketByDate = new Map(buckets.map((bucket) => [bucket.date, bucket]));

  for (const event of events) {
    const value = event.timestamp ?? event.createdAt;
    const timestamp = value ? new Date(value) : null;
    if (!timestamp || !Number.isFinite(timestamp.getTime())) continue;
    const bucket = bucketByDate.get(timestamp.toISOString().slice(0, 10));
    if (!bucket) continue;
    if (event.success === false) bucket.failures += 1;
    else bucket.successes += 1;
    bucket.total += 1;
  }

  const successes = buckets.reduce((sum, bucket) => sum + bucket.successes, 0);
  const failures = buckets.reduce((sum, bucket) => sum + bucket.failures, 0);
  return {
    days: buckets,
    successes,
    failures,
    total: successes + failures,
    maxDailyTotal: Math.max(0, ...buckets.map((bucket) => bucket.total)),
  };
}

export function buildPublishReadiness(summary = {}) {
  const products = summary.products ?? {};
  const showrooms = summary.showrooms ?? {};
  const ready = safeCount(products.published) + safeCount(showrooms.published);
  const total = ready
    + safeCount(products.draft)
    + safeCount(showrooms.draft)
    + safeCount(showrooms.unlisted);
  const score = total > 0 ? Math.round((ready / total) * 100) : null;
  return {
    score,
    ready,
    total,
    remaining: Math.max(0, total - ready),
    tone: score === null ? "neutral" : score >= 85 ? "healthy" : score >= 60 ? "attention" : "critical",
  };
}

export function selectVisualAssets(assets = [], limit = 4) {
  const boundedLimit = Math.max(1, Math.min(8, Number.isInteger(limit) ? limit : 4));
  return assets
    .map((asset) => ({
      ...asset,
      previewUrl: asset.previewImage?.publicUrl ?? asset.previewImage?.url ?? null,
    }))
    .sort((left, right) => {
      const previewPriority = Number(Boolean(right.previewUrl)) - Number(Boolean(left.previewUrl));
      if (previewPriority !== 0) return previewPriority;
      return timestampValue(right.updatedAt ?? right.createdAt) - timestampValue(left.updatedAt ?? left.createdAt);
    })
    .slice(0, boundedLimit);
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

function safeCount(value) {
  const count = Number(value ?? 0);
  return Number.isFinite(count) && count > 0 ? count : 0;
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
