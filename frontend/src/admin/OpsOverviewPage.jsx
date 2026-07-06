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
import { AdminError, StatusBadge } from "./AdminCommon";
import {
  loadAdminAssets,
  loadAdminProductsPage,
  loadAdminShowrooms,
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
  const [state, setState] = useState({
    loading: true,
    refreshing: false,
    errors: [],
    products: [],
    productTotals: null,
    showrooms: [],
    showroomTotals: null,
    assets: [],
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
    auditEvents: state.auditEvents,
  }), [state.products, state.productTotals, state.showrooms, state.showroomTotals, state.assets, state.auditEvents]);

  if (state.loading) {
    return <OpsOverviewSkeleton />;
  }

  return (
    <section className="admin-ops">
      <div className="admin-card admin-ops-header">
        <div>
          <h2>Operations Overview</h2>
          <p>Content health, publish blockers, asset readiness, and recent admin activity.</p>
        </div>
        <div className="admin-ops-header__actions">
          <span>Updated {formatRelativeTime(overview.generatedAt)}</span>
          <button
            type="button"
            className="admin-assets-button admin-assets-button--ghost"
            onClick={() => load({ refreshing: true })}
            disabled={state.refreshing}
          >
            <RefreshCcw size={14} />
            <span className="admin-assets-button__label">{state.refreshing ? "Refreshing" : "Refresh"}</span>
          </button>
        </div>
      </div>

      {state.errors.length > 0 && (
        <div className="admin-ops-alerts">
          {state.errors.map((entry) => (
            <AdminError key={entry.area} error={new Error(`${entry.area}: ${entry.message}`)} />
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
  const { products, showrooms, assets, audit } = overview.summary;
  const cards = [
    {
      label: "Products",
      value: products.total,
      detail: `${products.published} published / ${products.draft} draft`,
      icon: Package,
      href: "/admin/products",
    },
    {
      label: "Showrooms",
      value: showrooms.total,
      detail: `${showrooms.published} published / ${showrooms.draft} draft`,
      icon: Gauge,
      href: "/admin/showrooms",
    },
    {
      label: "Asset issues",
      value: assets.invalid + assets.missing,
      detail: `${assets.pending} pending`,
      icon: FileWarning,
      href: assets.invalid > 0 ? "/admin/assets?status=INVALID" : "/admin/assets?status=MISSING",
      tone: assets.invalid + assets.missing > 0 ? "danger" : "ok",
    },
    {
      label: "Audit failures",
      value: audit.recentFailures,
      detail: `${audit.recentTotal} recent events`,
      icon: Activity,
      href: "/admin/audit-events?success=false",
      tone: audit.recentFailures > 0 ? "danger" : "ok",
    },
  ];

  return (
    <div className="admin-ops-summary" aria-label="Operations summary">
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

function NeedsAttention({ issues, onNavigate }) {
  const visible = issues.slice(0, 12);
  return (
    <section className="admin-card admin-ops-panel admin-ops-panel--wide">
      <div className="admin-card-header">
        <div>
          <h2>Needs Attention</h2>
          <p>{issues.length === 0 ? "No operational issues detected." : `${issues.length} issue${issues.length === 1 ? "" : "s"} detected.`}</p>
        </div>
      </div>
      {visible.length === 0 ? (
        <div className="admin-ops-empty">
          <CheckCircle2 size={20} />
          <span>No publish or asset blockers found in the loaded data.</span>
        </div>
      ) : (
        <div className="admin-table-wrapper">
          <table className="admin-table admin-assets-table admin-ops-issues-table">
            <thead>
              <tr>
                <th>Severity</th>
                <th>Area</th>
                <th>Item</th>
                <th>Problem</th>
                <th>Updated</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((entry) => (
                <tr key={entry.id}>
                  <td><SeverityPill severity={entry.severity} /></td>
                  <td>{entry.area}</td>
                  <td className="admin-ops-item-cell">{entry.item}</td>
                  <td>{entry.problem}</td>
                  <td>{formatRelativeTime(entry.timestamp)}</td>
                  <td className="admin-row-actions admin-row-actions--icon">
                    <button
                      type="button"
                      className="admin-assets-button admin-assets-button--icon"
                      aria-label={entry.action}
                      title={entry.action}
                      onClick={() => onNavigate(entry.href)}
                    >
                      <ExternalLink size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function AssetHealth({ overview, onNavigate }) {
  const { assetHealth, summary } = overview;
  const status = assetHealth.byStatus;
  return (
    <section className="admin-card admin-ops-panel">
      <div className="admin-card-header">
        <div>
          <h2>Asset Health</h2>
          <p>{summary.assets.total} assets across {summary.assetKinds.model} models, {summary.assetKinds.hdr} HDRs, and {summary.assetKinds.image} images.</p>
        </div>
      </div>

      <div className="admin-ops-health-grid">
        <HealthButton label="Ready" value={status.ready} status="READY" href="/admin/assets?status=READY" onNavigate={onNavigate} />
        <HealthButton label="Pending" value={status.pending} status="PENDING" href="/admin/assets?status=PENDING" onNavigate={onNavigate} />
        <HealthButton label="Invalid" value={status.invalid} status="INVALID" href="/admin/assets?status=INVALID" onNavigate={onNavigate} />
        <HealthButton label="Missing" value={status.missing} status="MISSING" href="/admin/assets?status=MISSING" onNavigate={onNavigate} />
      </div>

      <div className="admin-ops-health-notes">
        <button type="button" onClick={() => onNavigate("/admin/assets?image=EMPTY")}>
          <Box size={14} />
          <span>{assetHealth.missingPreviews} missing previews</span>
        </button>
        <button type="button" onClick={() => onNavigate("/admin/assets?status=FAILED")}>
          <ShieldAlert size={14} />
          <span>{assetHealth.failedPreviews} failed previews</span>
        </button>
      </div>

      <div className="admin-ops-large-assets">
        <h3>Largest Asset Warnings</h3>
        {assetHealth.largeAssets.length === 0 ? (
          <p>No MODEL or HDR asset exceeds the current readiness thresholds.</p>
        ) : (
          <ul>
            {assetHealth.largeAssets.map((asset) => (
              <li key={asset.id}>
                <button type="button" onClick={() => onNavigate(`/admin/assets/${encodeURIComponent(asset.id)}/edit`)}>
                  <span>{asset.metadata?.name ?? asset.name ?? asset.key}</span>
                  <small>{asset.kind} - {formatBytes(asset.sizeBytes)}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function PublishReadiness({ overview, onNavigate }) {
  const { products, showrooms } = overview.summary;
  const productIssues = overview.issues.filter((issue) => issue.area === "Product");
  const showroomIssues = overview.issues.filter((issue) => issue.area === "Showroom");
  return (
    <section className="admin-card admin-ops-panel">
      <div className="admin-card-header">
        <div>
          <h2>Publish Readiness</h2>
          <p>Drafts, published content, and editor follow-ups from the loaded catalog pages.</p>
        </div>
      </div>
      <div className="admin-ops-readiness">
        <ReadinessRow icon={Package} label="Product drafts" value={products.draft} href="/admin/products?status=DRAFT" onNavigate={onNavigate} />
        <ReadinessRow icon={Archive} label="Archived products" value={products.archived} href="/admin/products?status=ARCHIVED" onNavigate={onNavigate} />
        <ReadinessRow icon={Gauge} label="Showroom drafts" value={showrooms.draft} href="/admin/showrooms?status=DRAFT" onNavigate={onNavigate} />
        <ReadinessRow icon={Clock3} label="Unlisted showrooms" value={showrooms.unlisted} href="/admin/showrooms?status=UNLISTED" onNavigate={onNavigate} />
      </div>
      <div className="admin-ops-readiness-footer">
        <span>{productIssues.length} product issue{productIssues.length === 1 ? "" : "s"}</span>
        <span>{showroomIssues.length} showroom issue{showroomIssues.length === 1 ? "" : "s"}</span>
      </div>
    </section>
  );
}

function RecentActivity({ events, onNavigate }) {
  return (
    <section className="admin-card admin-ops-panel">
      <div className="admin-card-header">
        <div>
          <h2>Recent Activity</h2>
          <p>Latest admin audit events.</p>
        </div>
        <button type="button" className="admin-assets-button admin-assets-button--ghost" onClick={() => onNavigate("/admin/audit-events")}>
          Audit Log
        </button>
      </div>
      {events.length === 0 ? (
        <div className="admin-ops-empty">
          <Database size={18} />
          <span>No audit events loaded.</span>
        </div>
      ) : (
        <div className="admin-ops-activity-list">
          {events.slice(0, 8).map((event) => (
            <button
              key={event.id ?? `${event.action}-${event.timestamp}`}
              type="button"
              className="admin-ops-activity"
              onClick={() => onNavigate(`/admin/audit-events?targetType=${encodeURIComponent(event.targetType ?? "")}`)}
            >
              <span className={`admin-ops-activity__dot${event.success === false ? " admin-ops-activity__dot--failed" : ""}`} />
              <span>
                <strong>{event.action ?? "admin.action"}</strong>
                <small>{event.actor ?? "admin"} - {formatRelativeTime(event.timestamp ?? event.createdAt)}</small>
              </span>
              <StatusBadge status={event.success === false ? "FAILURE" : "SUCCESS"} />
            </button>
          ))}
        </div>
      )}
    </section>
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

function HealthButton({ label, value, status, href, onNavigate }) {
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
  const [productsResult, productTotalsResult, showroomsResult, showroomTotalsResult, assetsResult, auditResult] = await Promise.allSettled([
    loadAdminProductsPage(adminApiKey, { limit: PAGE_LIMIT, offset: 0 }),
    loadProductStatusCounts(adminApiKey),
    loadAdminShowrooms(adminApiKey, { limit: PAGE_LIMIT, offset: 0 }),
    loadShowroomStatusCounts(adminApiKey),
    loadAdminAssets(adminApiKey, { limit: PAGE_LIMIT, offset: 0 }),
    loadAuditEvents(adminApiKey, { limit: 20, offset: 0 }),
  ]);

  return { productsResult, productTotalsResult, showroomsResult, showroomTotalsResult, assetsResult, auditResult };
}

function mergeOverviewState(current, result) {
  const {
    productsResult,
    productTotalsResult,
    showroomsResult,
    showroomTotalsResult,
    assetsResult,
    auditResult,
  } = result;
  const errors = collectErrors([
    ["Products", productsResult],
    ["Product totals", productTotalsResult],
    ["Showrooms", showroomsResult],
    ["Showroom totals", showroomTotalsResult],
    ["Assets", assetsResult],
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
