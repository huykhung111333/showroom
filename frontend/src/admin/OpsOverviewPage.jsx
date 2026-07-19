import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Archive,
  Box,
  CheckCircle2,
  Clock3,
  Database,
  ExternalLink,
  FileWarning,
  Gauge,
  Package,
  RefreshCcw,
  ShieldAlert,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { AdminError, StatusBadge } from "./AdminCommon";
import { DataTable } from "./primitives/DataTable.jsx";
import { PageHeader } from "./primitives/PageHeader.jsx";
import {
  loadAdminAssets,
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
} from "./opsOverviewModel";

const PAGE_LIMIT = 100;

export function OpsOverviewPage({ adminApiKey, onNavigate }) {
  const { t } = useTranslation("admin");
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
    const result = await fetchOpsOverviewSources(adminApiKey);
    if (requestIdRef.current === requestId) {
      setState((current) => mergeOverviewState(current, result));
    }
  }, [adminApiKey]);

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    fetchOpsOverviewSources(adminApiKey).then((result) => {
      if (requestIdRef.current === requestId) {
        setState((current) => mergeOverviewState(current, result));
      }
    });
  }, [adminApiKey]);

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
            <span className="admin-ops-header__updated">{t("opsOverview.updated", { time: formatRelativeTime(t, overview.generatedAt) })}</span>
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
            <AdminError key={entry.area} error={{ message: `${entry.area}: ${entry.message}` }} />
          ))}
        </div>
      )}

      <SummaryStrip overview={overview} onNavigate={onNavigate} />

      <div className="admin-ops-grid">
        <NeedsAttention issues={overview.issues} onNavigate={onNavigate} />
        <AssetHealth overview={overview} onNavigate={onNavigate} />
      </div>

      <div className="admin-ops-grid admin-ops-grid--lower">
        <PublishReadiness overview={overview} onNavigate={onNavigate} />
        <RecentActivity events={overview.recentActivity} onNavigate={onNavigate} />
      </div>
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
          className={`admin-ops-summary-card${tone ? ` admin-ops-summary-card--${tone}` : ""}`}
          onClick={() => onNavigate(href)}
        >
          <span className="admin-ops-summary-card__icon"><Icon size={16} /></span>
          <span className="admin-ops-summary-card__body">
            <strong>{value}</strong>
            <span>{label}</span>
            <small>{detail}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

function useIssueText(entry) {
  const { t } = useTranslation("admin");
  const { i18n } = useTranslation();
  const params = { ...entry.problemParams };
  if (params.sizeBytes != null) {
    params.size = formatBytes(params.sizeBytes, i18n.language);
    delete params.sizeBytes;
  }
  if (params.modelStatus != null) {
    params.state = t(`products.modelState.${params.modelStatus}`).toLowerCase();
    delete params.modelStatus;
  }
  if (params.targetType != null) {
    params.targetType = t(`audit.targetType.${params.targetType}`, { defaultValue: params.targetType });
  }
  return {
    area: t(`opsOverview.area.${entry.area}`, { defaultValue: entry.area }),
    problem: t(`opsOverview.problem.${entry.problemKey}`, params),
    action: t(`opsOverview.action.${entry.actionKey}`),
  };
}

function NeedsAttention({ issues, onNavigate }) {
  const { t } = useTranslation("admin");
  const visible = issues.slice(0, 12);
  return (
    <section className="admin-card admin-ops-panel admin-ops-panel--wide">
      <div className="admin-card-header">
        <div>
          <h2>{t("opsOverview.needsAttentionHeading")}</h2>
          <p>{issues.length === 0 ? t("opsOverview.noIssuesDetected") : t("opsOverview.issuesDetected", { count: issues.length })}</p>
        </div>
      </div>
      {visible.length === 0 ? (
        <div className="admin-ops-empty">
          <CheckCircle2 size={20} />
          <span>{t("opsOverview.noBlockersFound")}</span>
        </div>
      ) : (
        <DataTable tableClassName="admin-assets-table admin-ops-issues-table">
          <thead>
            <tr>
              <th>{t("opsOverview.colSeverity")}</th>
              <th>{t("opsOverview.colArea")}</th>
              <th>{t("opsOverview.colItem")}</th>
              <th>{t("opsOverview.colProblem")}</th>
              <th>{t("opsOverview.colUpdated")}</th>
              <th>{t("opsOverview.colAction")}</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((entry) => (
              <IssueRow key={entry.id} entry={entry} onNavigate={onNavigate} />
            ))}
          </tbody>
        </DataTable>
      )}
    </section>
  );
}

function IssueRow({ entry, onNavigate }) {
  const { t } = useTranslation("admin");
  const { area, problem, action } = useIssueText(entry);
  return (
    <tr className="admin-assets-row">
      <td><SeverityPill severity={entry.severity} /></td>
      <td>{area}</td>
      <td className="admin-ops-item-cell">{entry.item}</td>
      <td>{problem}</td>
      <td>{formatRelativeTime(t, entry.timestamp)}</td>
      <td className="admin-row-actions--icon">
        <div className="admin-row-actions admin-row-actions--icon">
          <button
            type="button"
            className="admin-assets-button admin-assets-button--icon"
            aria-label={action}
            title={action}
            onClick={() => onNavigate(entry.href)}
          >
            <ExternalLink size={14} />
          </button>
        </div>
      </td>
    </tr>
  );
}

function AssetHealth({ overview, onNavigate }) {
  const { t } = useTranslation("admin");
  const { assetHealth, summary } = overview;
  const status = assetHealth.byStatus;
  return (
    <section className="admin-card admin-ops-panel">
      <div className="admin-card-header">
        <div>
          <h2>{t("opsOverview.assetHealthHeading")}</h2>
          <p>{t("opsOverview.assetHealthSummary", { total: summary.assets.total, model: summary.assetKinds.model, hdr: summary.assetKinds.hdr, image: summary.assetKinds.image })}</p>
        </div>
      </div>

      <div className="admin-ops-health-grid">
        <HealthButton labelKey="READY" value={status.ready} status="READY" href="/admin/assets?status=READY" onNavigate={onNavigate} />
        <HealthButton labelKey="PENDING" value={status.pending} status="PENDING" href="/admin/assets?status=PENDING" onNavigate={onNavigate} />
        <HealthButton labelKey="INVALID" value={status.invalid} status="INVALID" href="/admin/assets?status=INVALID" onNavigate={onNavigate} />
        <HealthButton labelKey="MISSING" value={status.missing} status="MISSING" href="/admin/assets?status=MISSING" onNavigate={onNavigate} />
      </div>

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
            {assetHealth.largeAssets.map((asset) => (
              <LargeAssetRow key={asset.id} asset={asset} onNavigate={onNavigate} />
            ))}
          </ul>
        )}
      </div>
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
  const productIssues = overview.issues.filter((issue) => issue.area === "Product");
  const showroomIssues = overview.issues.filter((issue) => issue.area === "Showroom");
  return (
    <section className="admin-card admin-ops-panel">
      <div className="admin-card-header">
        <div>
          <h2>{t("opsOverview.publishReadinessHeading")}</h2>
          <p>{t("opsOverview.publishReadinessTagline")}</p>
        </div>
      </div>
      <div className="admin-ops-readiness">
        <ReadinessRow icon={Package} label={t("opsOverview.productDrafts")} value={products.draft} href="/admin/products?status=DRAFT" onNavigate={onNavigate} />
        <ReadinessRow icon={Archive} label={t("opsOverview.archivedProducts")} value={products.archived} href="/admin/products?status=ARCHIVED" onNavigate={onNavigate} />
        <ReadinessRow icon={Gauge} label={t("opsOverview.showroomDrafts")} value={showrooms.draft} href="/admin/showrooms?status=DRAFT" onNavigate={onNavigate} />
        <ReadinessRow icon={Clock3} label={t("opsOverview.unlistedShowrooms")} value={showrooms.unlisted} href="/admin/showrooms?status=UNLISTED" onNavigate={onNavigate} />
      </div>
      <div className="admin-ops-readiness-footer">
        <span>{t("opsOverview.productIssues", { count: productIssues.length })}</span>
        <span>{t("opsOverview.showroomIssues", { count: showroomIssues.length })}</span>
      </div>
    </section>
  );
}

function RecentActivity({ events, onNavigate }) {
  const { t } = useTranslation("admin");
  return (
    <section className="admin-card admin-ops-panel">
      <div className="admin-card-header">
        <div>
          <h2>{t("opsOverview.recentActivityHeading")}</h2>
          <p>{t("opsOverview.recentActivityTagline")}</p>
        </div>
        <button type="button" className="admin-assets-button admin-assets-button--ghost" onClick={() => onNavigate("/admin/audit-events")}>
          {t("opsOverview.auditLogButton")}
        </button>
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

function ActivityRow({ event, onNavigate }) {
  const { t } = useTranslation("admin");
  return (
    <button
      type="button"
      className="admin-ops-activity"
      onClick={() => onNavigate(`/admin/audit-events?targetType=${encodeURIComponent(event.targetType ?? "")}`)}
    >
      <span className={`admin-ops-activity__dot${event.success === false ? " admin-ops-activity__dot--failed" : ""}`} />
      <span>
        <strong>{event.action ?? t("opsOverview.fallbackAction")}</strong>
        <small>{event.actor ?? t("opsOverview.fallbackActor")} - {formatRelativeTime(t, event.timestamp ?? event.createdAt)}</small>
      </span>
      <StatusBadge status={event.success === false ? "FAILURE" : "SUCCESS"} />
    </button>
  );
}

function SeverityPill({ severity }) {
  const icon = severity === "critical" ? ShieldAlert : severity === "warning" ? AlertTriangle : Activity;
  const Icon = icon;
  return (
    <span className={`admin-ops-severity admin-ops-severity--${severity}`}>
      <Icon size={12} />
      {severity}
    </span>
  );
}

function HealthButton({ labelKey, value, status, href, onNavigate }) {
  const { t } = useTranslation("admin");
  const label = ["READY", "PENDING"].includes(labelKey)
    ? t(`status.${labelKey}`, { ns: "common" })
    : t(`products.modelState.${labelKey}`);
  return (
    <button type="button" className="admin-ops-health" onClick={() => onNavigate(href)}>
      <StatusBadge status={status} />
      <strong>{value}</strong>
      <span>{label}</span>
    </button>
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

async function fetchOpsOverviewSources(adminApiKey) {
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
    loadAdminAssets(adminApiKey, { limit: PAGE_LIMIT, offset: 0 }),
    loadAssetStatusCounts(adminApiKey),
    loadAssetTriage(adminApiKey),
    loadAuditEvents(adminApiKey, { limit: 20, offset: 0 }),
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
