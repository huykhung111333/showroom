import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Archive,
  Box,
  CheckCircle2,
  Clock3,
  Database,
  FileWarning,
  Gauge,
  Image,
  Package,
  RefreshCcw,
  ShieldAlert,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { AdminError, StatusBadge } from "./AdminCommon";
import { PageHeader } from "./primitives/PageHeader.jsx";
import {
  AssetComposition,
  OperationsPulse,
  ReadinessGauge,
  VisualAssetsPanel,
} from "./OpsOverviewVisuals.jsx";
import {
  loadAdminAssetsPage,
  loadAdminProductsPage,
  loadAdminShowrooms,
  loadAssetStatusCounts,
  loadAssetTriage,
  loadAuditEvents,
  loadProductStatusCounts,
  loadShowroomStatusCounts,
} from "./adminApi";
import {
  buildOpsOverview,
  formatBytes,
  formatRelativeTime,
  normalizeOpsOverviewView,
} from "./opsOverviewModel";
import {
  formatOpsAuditAction,
  getOpsOverviewStatus,
} from "./opsOverviewPresentation";

const PAGE_LIMIT = 100;
const AUDIT_READ_PERMISSIONS = new Set(["system.audit.read", "org.audit.read"]);

export function OpsOverviewPage({ adminApiKey, onNavigate, permissions = [], search = "" }) {
  const { t } = useTranslation("admin");
  const canReadAudit = permissions.some((permission) => AUDIT_READ_PERMISSIONS.has(permission));
  const [state, setState] = useState({
    loading: true,
    refreshing: false,
    errors: [],
    products: [],
    productTotals: null,
    showrooms: [],
    showroomTotals: null,
    assets: [],
    assetTotals: null,
    assetTriage: null,
    auditEvents: [],
  });

  const requestIdRef = useRef(0);

  const load = useCallback(async ({ refreshing = false } = {}) => {
    const requestId = ++requestIdRef.current;
    if (refreshing) {
      setState((current) => ({ ...current, refreshing: true, errors: [] }));
    }
    const result = await fetchOpsOverviewSources(adminApiKey, { canReadAudit });
    if (requestIdRef.current === requestId) {
      setState((current) => mergeOverviewState(current, result));
    }
  }, [adminApiKey, canReadAudit]);

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    fetchOpsOverviewSources(adminApiKey, { canReadAudit }).then((result) => {
      if (requestIdRef.current === requestId) {
        setState((current) => mergeOverviewState(current, result));
      }
    });
  }, [adminApiKey, canReadAudit]);

  const overview = useMemo(() => buildOpsOverview({
    products: state.products,
    productTotals: state.productTotals,
    showrooms: state.showrooms,
    showroomTotals: state.showroomTotals,
    assets: state.assets,
    assetTotals: state.assetTotals,
    assetTriage: state.assetTriage,
    auditEvents: state.auditEvents,
  }), [state.products, state.productTotals, state.showrooms, state.showroomTotals, state.assets, state.assetTotals, state.assetTriage, state.auditEvents]);
  const operationsStatus = getOpsOverviewStatus({ errors: state.errors, issues: overview.issues });
  const activeView = normalizeOpsOverviewView(new URLSearchParams(search).get("view"));
  const [visibleGroupCount, setVisibleGroupCount] = useState(6);
  const selectView = useCallback((view) => {
    const params = new URLSearchParams(search);
    params.set("view", view);
    onNavigate(`/admin?${params.toString()}`);
  }, [onNavigate, search]);
  const OperationsStatusIcon = operationsStatus === "healthy"
    ? CheckCircle2
    : operationsStatus === "partial"
      ? Database
      : operationsStatus === "critical"
        ? ShieldAlert
        : AlertTriangle;

  if (state.loading) {
    return <OpsOverviewSkeleton />;
  }

  return (
    <section className="admin-ops">
      <PageHeader
        title={t("opsOverview.heading")}
        description={t("opsOverview.tagline")}
        actions={
          <>
            <div className="admin-ops-header__meta">
              <span className={`admin-ops-system-status admin-ops-system-status--${operationsStatus}`} role="status" aria-live="polite">
                <OperationsStatusIcon size={14} aria-hidden="true" />
                <span>{t(`opsOverview.systemStatus.${operationsStatus}`)}</span>
              </span>
              <span className="admin-ops-header__updated">{t("opsOverview.updated", { time: formatRelativeTime(t, overview.generatedAt) })}</span>
            </div>
            <button
              type="button"
              className="admin-assets-button admin-assets-button--ghost"
              aria-label={state.refreshing ? t("opsOverview.refreshing") : t("opsOverview.refresh")}
              title={state.refreshing ? t("opsOverview.refreshing") : t("opsOverview.refresh")}
              onClick={() => load({ refreshing: true })}
              disabled={state.refreshing}
            >
              <RefreshCcw size={14} />
              <span className="admin-assets-button__label">{state.refreshing ? t("opsOverview.refreshing") : t("opsOverview.refresh")}</span>
            </button>
          </>
        }
      />

      {state.errors.length > 0 && (
        <div className="admin-ops-alerts">
          {state.errors.map((entry) => (
            <AdminError
              key={entry.area}
              error={{ message: `${entry.area}: ${entry.message}` }}
              onDismiss={() => setState((current) => ({
                ...current,
                errors: current.errors.filter((currentEntry) => currentEntry.area !== entry.area),
              }))}
            />
          ))}
        </div>
      )}

      <SummaryStrip overview={overview} onNavigate={onNavigate} />

      <div className="admin-ops-insights">
        <OperationsPulse pulse={overview.activityPulse} />
        <PublishReadiness overview={overview} onNavigate={onNavigate} />
      </div>

      <OverviewTabs
        activeView={activeView}
        overview={overview}
        onSelect={selectView}
        onNavigate={onNavigate}
        visibleGroupCount={visibleGroupCount}
        onShowMore={() => setVisibleGroupCount((count) => count + 6)}
      />
    </section>
  );
}

function SummaryStrip({ overview, onNavigate }) {
  const { t } = useTranslation("admin");
  const { products, showrooms, assets, audit } = overview.summary;
  const cards = [
    {
      label: t("opsOverview.cardProducts"),
      value: products.total,
      detail: t("opsOverview.cardProductsDetail", { published: products.published, draft: products.draft }),
      icon: Package,
      href: "/admin/products",
    },
    {
      label: t("opsOverview.cardShowrooms"),
      value: showrooms.total,
      detail: t("opsOverview.cardShowroomsDetail", { published: showrooms.published, draft: showrooms.draft }),
      icon: Gauge,
      href: "/admin/showrooms",
    },
    {
      label: t("opsOverview.cardAssetIssues"),
      value: assets.invalid + assets.missing,
      detail: t("opsOverview.cardAssetIssuesDetail", { pending: assets.pending }),
      icon: FileWarning,
      href: assets.invalid > 0 ? "/admin/assets?status=INVALID" : "/admin/assets?status=MISSING",
      tone: assets.invalid + assets.missing > 0 ? "danger" : "ok",
    },
    {
      label: t("opsOverview.cardAuditFailures"),
      value: audit.recentFailures,
      detail: t("opsOverview.cardAuditFailuresDetail", { count: audit.recentTotal }),
      icon: Activity,
      href: "/admin/audit-events?success=false",
      tone: audit.recentFailures > 0 ? "danger" : "ok",
    },
  ];

  return (
    <div className="admin-ops-summary" aria-label={t("opsOverview.summaryAriaLabel")}>
      {cards.map(({ label, value, detail, icon: Icon, href, tone }) => (
        <button
          key={label}
          type="button"
          className={`admin-ops-summary-card${tone ? ` admin-ops-summary-card--${tone}` : ""}${value === 0 ? " admin-ops-summary-card--zero" : ""}`}
          onClick={() => onNavigate(href)}
        >
          <span className="admin-ops-summary-card__icon"><Icon size={17} aria-hidden="true" /></span>
          <span className="admin-ops-summary-card__body">
            <span className="admin-ops-summary-card__label">{label}</span>
            <strong>{value}</strong>
            <small>{detail}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

function OverviewTabs({ activeView, overview, onSelect, onNavigate, visibleGroupCount, onShowMore }) {
  const { t } = useTranslation("admin");
  const tabs = [
    { id: "attention", icon: AlertTriangle, badge: overview.issueDigest.total },
    { id: "assets", icon: Box, badge: overview.summary.assets.total },
    { id: "activity", icon: Activity, badge: overview.activityDigest.total },
    { id: "library", icon: Image },
  ];
  const handleKeyDown = (event, index) => {
    const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const direction = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
    const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + direction + tabs.length) % tabs.length;
    const nextView = tabs[nextIndex].id;
    onSelect(nextView);
    event.currentTarget.parentElement?.querySelector(`[data-ops-tab="${nextView}"]`)?.focus();
  };
  return (
    <section className="admin-ops-tabs-shell">
      <div className="admin-ops-tabs" role="tablist" aria-label={t("opsOverview.tabsAriaLabel")}>
        {tabs.map(({ id, icon: Icon, badge }, index) => (
          <button
            key={id}
            id={`ops-tab-${id}`}
            data-ops-tab={id}
            type="button"
            role="tab"
            aria-selected={activeView === id}
            aria-controls={`ops-panel-${id}`}
            tabIndex={activeView === id ? 0 : -1}
            className={`admin-ops-tab${activeView === id ? " admin-ops-tab--active" : ""}`}
            onClick={() => onSelect(id)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            <Icon size={15} aria-hidden="true" />
            <span>{t(`opsOverview.tabs.${id}`)}</span>
            {badge !== undefined && <strong>{badge}</strong>}
          </button>
        ))}
      </div>
      <div id={`ops-panel-${activeView}`} role="tabpanel" aria-labelledby={`ops-tab-${activeView}`} className="admin-ops-tab-panel">
        {activeView === "attention" && <NeedsAttention digest={overview.issueDigest} visibleGroupCount={visibleGroupCount} onShowMore={onShowMore} onNavigate={onNavigate} />}
        {activeView === "assets" && <AssetHealth overview={overview} onNavigate={onNavigate} />}
        {activeView === "activity" && <RecentActivity events={overview.recentActivity} digest={overview.activityDigest} onNavigate={onNavigate} />}
        {activeView === "library" && <LibraryPanel overview={overview} onNavigate={onNavigate} />}
      </div>
    </section>
  );
}

function NeedsAttention({ digest, visibleGroupCount, onShowMore, onNavigate }) {
  const { t } = useTranslation("admin");
  const groups = digest.groups.slice(0, visibleGroupCount);
  return (
    <section className="admin-card admin-ops-panel admin-ops-panel--attention">
      <div className="admin-card-header">
        <div><h2>{t("opsOverview.needsAttentionHeading")}</h2><p>{t("opsOverview.loadedIssueWindow", { count: digest.total })}</p></div>
        <div className={`admin-ops-attention-total${digest.severity.critical > 0 ? " admin-ops-attention-total--critical" : ""}`} aria-label={t("opsOverview.attentionTotal", { count: digest.total })}><strong>{digest.total}</strong><span>{t("opsOverview.attentionTotal")}</span></div>
      </div>
      <div className="admin-ops-severity-summary">
        {Object.entries(digest.severity).map(([severity, count]) => <div key={severity} className={`admin-ops-severity-summary__item--${severity}`}><SeverityPill severity={severity} /><strong>{count}</strong></div>)}
      </div>
      <IssueDistribution areas={digest.areas} total={digest.total} />
      {groups.length === 0 ? <div className="admin-ops-empty"><CheckCircle2 size={20} /><span>{t("opsOverview.noBlockersFound")}</span></div> : (
        <div className="admin-ops-issue-groups">
          {groups.map((group) => <IssueGroupRow key={group.id} group={group} onNavigate={onNavigate} />)}
        </div>
      )}
      {digest.groups.length > groups.length && <button type="button" className="admin-assets-button admin-assets-button--ghost admin-ops-show-more" onClick={onShowMore}>{t("opsOverview.showMoreGroups", { count: Math.min(6, digest.groups.length - groups.length) })}</button>}
    </section>
  );
}

function IssueDistribution({ areas, total }) {
  const { t } = useTranslation("admin");
  return <div className="admin-ops-issue-distribution"><div><strong>{t("opsOverview.issuesByArea")}</strong><span>{t("opsOverview.issuesDetected", { count: total })}</span></div><div className="admin-ops-issue-distribution__bar" role="img" aria-label={t("opsOverview.issueDistributionAriaLabel", { asset: areas[0]?.count ?? 0, product: areas[1]?.count ?? 0, showroom: areas[2]?.count ?? 0, audit: areas[3]?.count ?? 0 })}>{areas.filter(({ count }) => count > 0).map(({ area, count }) => <i key={area} className={`admin-ops-issue-distribution__segment admin-ops-issue-distribution__segment--${area.toLowerCase()}`} style={{ "--ops-segment": count }} />)}</div><div className="admin-ops-issue-distribution__legend">{areas.map(({ area, count }) => <span key={area}><i className={`admin-ops-issue-distribution__dot admin-ops-issue-distribution__dot--${area.toLowerCase()}`} />{t(`opsOverview.area.${area}`)} <strong>{count}</strong></span>)}</div></div>;
}

function IssueGroupRow({ group, onNavigate }) {
  const { t } = useTranslation("admin");
  return <button type="button" className="admin-ops-issue-group" onClick={() => onNavigate(group.href)}><span className="admin-ops-issue-group__severity"><SeverityPill severity={group.severity} /></span><span className="admin-ops-issue-group__copy"><strong>{t(`opsOverview.problemGroup.${group.problemKey}`)}</strong><small>{t(`opsOverview.area.${group.area}`)} · {group.examples.join(" · ")}</small></span><span className="admin-ops-issue-group__meta"><strong>{group.count}</strong><small>{formatRelativeTime(t, group.latestTimestamp)}</small></span></button>;
}

function AssetHealth({ overview, onNavigate }) {
  const { t } = useTranslation("admin");
  const { assetHealth, summary } = overview;
  const status = assetHealth.byStatus;
  return (
    <section className="admin-card admin-ops-panel admin-ops-panel--assets">
      <div className="admin-card-header">
        <div>
          <h2>{t("opsOverview.assetHealthHeading")}</h2>
          <p>{t("opsOverview.assetHealthSummary", { total: summary.assets.total, model: summary.assetKinds.model, hdr: summary.assetKinds.hdr, image: summary.assetKinds.image })}</p>
        </div>
      </div>

      <AssetComposition counts={{ ...status, ...summary.assets }} onNavigate={onNavigate} />

      {/* Rollup counts only — no server-side filter exists for "missing
          preview" or "preview failed" (Phase 4b dropped the image/preview
          filters as having no cheap server equivalent), so these aren't
          links. The affected assets are individually actionable above, in
          Needs Attention, which links straight to each one. */}
      <div className="admin-ops-health-notes">
        <span className="admin-ops-health-note">
          <Box size={14} />
          <span>{t("opsOverview.missingPreviews", { count: assetHealth.missingPreviews })}</span>
        </span>
        <span className="admin-ops-health-note">
          <ShieldAlert size={14} />
          <span>{t("opsOverview.failedPreviews", { count: assetHealth.failedPreviews })}</span>
        </span>
      </div>

      <div className="admin-ops-large-assets">
        <h3>{t("opsOverview.largestAssetWarningsHeading")}</h3>
        {assetHealth.largeAssets.length === 0 ? (
          <p>{t("opsOverview.noLargeAssets")}</p>
        ) : (
          <ul>
            {assetHealth.largeAssets.slice(0, 3).map((asset) => (
              <LargeAssetRow key={asset.id} asset={asset} onNavigate={onNavigate} />
            ))}
          </ul>
        )}
      </div>
      <button type="button" className="admin-assets-button admin-assets-button--ghost admin-ops-panel-cta" onClick={() => onNavigate("/admin/assets")}>{t("opsOverview.viewAssets")}</button>
    </section>
  );
}

function LargeAssetRow({ asset, onNavigate }) {
  const { i18n } = useTranslation();
  return (
    <li>
      <button type="button" onClick={() => onNavigate(`/admin/assets/${encodeURIComponent(asset.id)}/edit`)}>
        <span>{asset.metadata?.name ?? asset.name ?? asset.key}</span>
        <small>{asset.kind} - {formatBytes(asset.sizeBytes, i18n.language)}</small>
      </button>
    </li>
  );
}

function PublishReadiness({ overview, onNavigate }) {
  const { t } = useTranslation("admin");
  const { products, showrooms } = overview.summary;
  return (
    <section className="admin-card admin-ops-panel admin-ops-panel--readiness">
      <div className="admin-card-header">
        <div>
          <h2>{t("opsOverview.publishReadinessHeading")}</h2>
          <p>{t("opsOverview.publishReadinessTagline")}</p>
        </div>
      </div>
      <ReadinessGauge readiness={overview.publishReadiness} />
      <div className="admin-ops-readiness">
        <ReadinessRow icon={Package} label={t("opsOverview.productDrafts")} value={products.draft} href="/admin/products?status=DRAFT" onNavigate={onNavigate} />
        <ReadinessRow icon={Archive} label={t("opsOverview.archivedProducts")} value={products.archived} href="/admin/products?status=ARCHIVED" onNavigate={onNavigate} />
        <ReadinessRow icon={Gauge} label={t("opsOverview.showroomDrafts")} value={showrooms.draft} href="/admin/showrooms?status=DRAFT" onNavigate={onNavigate} />
        <ReadinessRow icon={Clock3} label={t("opsOverview.unlistedShowrooms")} value={showrooms.unlisted} href="/admin/showrooms?status=UNLISTED" onNavigate={onNavigate} />
      </div>
    </section>
  );
}

function RecentActivity({ events, digest, onNavigate }) {
  const { t } = useTranslation("admin");
  return (
    <section className="admin-card admin-ops-panel admin-ops-panel--activity">
      <div className="admin-card-header">
        <div>
          <h2>{t("opsOverview.recentActivityHeading")}</h2>
          <p>{t("opsOverview.loadedActivityWindow", { count: digest.total })}</p>
        </div>
        <button type="button" className="admin-assets-button admin-assets-button--ghost" onClick={() => onNavigate("/admin/audit-events")}>
          {t("opsOverview.auditLogButton")}
        </button>
      </div>
      <div className="admin-ops-activity-summary">
        <ActivitySummaryStat label={t("opsOverview.activitySuccesses")} value={digest.successes} tone="success" />
        <ActivitySummaryStat label={t("opsOverview.activityFailures")} value={digest.failures} tone="failure" />
        <ActivitySummaryStat label={t("opsOverview.activityActors")} value={digest.uniqueActors} />
      </div>
      {events.length === 0 ? (
        <div className="admin-ops-empty">
          <Database size={18} />
          <span>{t("opsOverview.noAuditEvents")}</span>
        </div>
      ) : (
        <div className="admin-ops-activity-list">
          {events.slice(0, 8).map((event) => (
            <ActivityRow key={event.id ?? `${event.action}-${event.timestamp}`} event={event} onNavigate={onNavigate} />
          ))}
        </div>
      )}
    </section>
  );
}

function ActivitySummaryStat({ label, value, tone }) {
  return <div className={`admin-ops-activity-stat${tone ? ` admin-ops-activity-stat--${tone}` : ""}`}><span>{label}</span><strong>{value}</strong></div>;
}

function LibraryPanel({ overview, onNavigate }) {
  const { t } = useTranslation("admin");
  const { assetKinds } = overview.summary;
  const kinds = [{ key: "MODEL", value: assetKinds.model }, { key: "HDR", value: assetKinds.hdr }, { key: "IMAGE", value: assetKinds.image }];
  return <>
    <section className="admin-card admin-ops-panel admin-ops-library-summary">
      <div className="admin-card-header"><div><h2>{t("opsOverview.libraryCompositionHeading")}</h2><p>{t("opsOverview.libraryCompositionTagline")}</p></div><button type="button" className="admin-assets-button admin-assets-button--ghost" onClick={() => onNavigate("/admin/assets")}>{t("opsOverview.viewAssets")}</button></div>
      <div className="admin-ops-library-kinds">{kinds.map(({ key, value }) => <div key={key}><span>{t(`opsOverview.assetKind.${key}`)}</span><strong>{value}</strong></div>)}</div>
    </section>
    <VisualAssetsPanel assets={overview.visualAssets} onNavigate={onNavigate} />
  </>;
}

function ActivityRow({ event, onNavigate }) {
  const { t } = useTranslation("admin");
  const actionCode = event.action ?? t("opsOverview.fallbackAction");
  const actionLabel = formatOpsAuditAction(t, event.action) ?? actionCode;
  return (
    <button
      type="button"
      className="admin-ops-activity"
      onClick={() => onNavigate(`/admin/audit-events?targetType=${encodeURIComponent(event.targetType ?? "")}`)}
    >
      <span className={`admin-ops-activity__dot${event.success === false ? " admin-ops-activity__dot--failed" : ""}`} />
      <span>
        <strong title={actionCode}>{actionLabel}</strong>
        <small>{event.actor ?? t("opsOverview.fallbackActor")} - {formatRelativeTime(t, event.timestamp ?? event.createdAt)}</small>
      </span>
      <StatusBadge status={event.success === false ? "FAILURE" : "SUCCESS"} />
    </button>
  );
}

function SeverityPill({ severity }) {
  const { t } = useTranslation("admin");
  const icon = severity === "critical" ? ShieldAlert : severity === "warning" ? AlertTriangle : Activity;
  const Icon = icon;
  return (
    <span className={`admin-ops-severity admin-ops-severity--${severity}`}>
      <Icon size={12} />
      {t(`opsOverview.severity.${severity}`)}
    </span>
  );
}

function ReadinessRow({ icon: Icon, label, value, href, onNavigate }) {
  return (
    <button type="button" className="admin-ops-readiness-row" onClick={() => onNavigate(href)}>
      <Icon size={15} />
      <span>{label}</span>
      <strong>{value}</strong>
    </button>
  );
}

function OpsOverviewSkeleton() {
  return (
    <section className="admin-ops">
      <div className="admin-card">
        <div className="skeleton" style={{ width: "12rem", height: "1rem" }} />
        <div className="skeleton" style={{ width: "28rem", maxWidth: "100%", height: "0.75rem" }} />
      </div>
      <div className="admin-ops-summary">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="admin-ops-summary-card admin-ops-summary-card--skeleton">
            <div className="skeleton" style={{ width: "2rem", height: "2rem" }} />
            <div className="skeleton" style={{ width: "8rem", height: "3rem" }} />
          </div>
        ))}
      </div>
    </section>
  );
}

async function fetchOpsOverviewSources(adminApiKey, { canReadAudit }) {
  const [
    productsResult,
    productTotalsResult,
    showroomsResult,
    showroomTotalsResult,
    assetsResult,
    assetTotalsResult,
    assetTriageResult,
    auditResult,
  ] = await Promise.allSettled([
    loadAdminProductsPage(adminApiKey, { limit: PAGE_LIMIT, offset: 0 }),
    loadProductStatusCounts(adminApiKey),
    loadAdminShowrooms(adminApiKey, { limit: PAGE_LIMIT, offset: 0 }),
    loadShowroomStatusCounts(adminApiKey),
    loadAdminAssetsPage(adminApiKey, { limit: PAGE_LIMIT, offset: 0 }).then((page) => page.data),
    loadAssetStatusCounts(adminApiKey),
    loadAssetTriage(adminApiKey),
    canReadAudit ? loadAuditEvents(adminApiKey, { limit: 100, offset: 0 }) : Promise.resolve({ items: [] }),
  ]);

  return {
    productsResult,
    productTotalsResult,
    showroomsResult,
    showroomTotalsResult,
    assetsResult,
    assetTotalsResult,
    assetTriageResult,
    auditResult,
  };
}

function mergeOverviewState(current, result) {
  const {
    productsResult,
    productTotalsResult,
    showroomsResult,
    showroomTotalsResult,
    assetsResult,
    assetTotalsResult,
    assetTriageResult,
    auditResult,
  } = result;
  const errors = collectErrors([
    ["Products", productsResult],
    ["Product totals", productTotalsResult],
    ["Showrooms", showroomsResult],
    ["Showroom totals", showroomTotalsResult],
    ["Assets", assetsResult],
    ["Asset totals", assetTotalsResult],
    ["Asset triage", assetTriageResult],
    ["Audit", auditResult],
  ]);

  return {
    ...current,
    loading: false,
    refreshing: false,
    errors,
    products: valueOr(productsResult, current.products, (value) => value.data ?? []),
    productTotals: valueOr(productTotalsResult, current.productTotals),
    showrooms: valueOr(showroomsResult, current.showrooms, (value) => value.data ?? []),
    showroomTotals: valueOr(showroomTotalsResult, current.showroomTotals),
    assets: valueOr(assetsResult, current.assets),
    assetTotals: valueOr(assetTotalsResult, current.assetTotals),
    assetTriage: valueOr(assetTriageResult, current.assetTriage),
    auditEvents: valueOr(auditResult, current.auditEvents, (value) => value.items ?? []),
  };
}

function collectErrors(results) {
  return results
    .filter(([, result]) => result.status === "rejected" && result.reason?.name !== "AbortError")
    .map(([area, result]) => ({ area, message: result.reason?.message ?? "Request failed" }));
}

function valueOr(result, fallback, map = (value) => value) {
  return result.status === "fulfilled" ? map(result.value) : fallback;
}
