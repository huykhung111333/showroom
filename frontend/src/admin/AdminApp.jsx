import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import "./admin.css";
import {
  Archive,
  Box,
  Building2,
  ClipboardList,
  EyeOff,
  Filter,
  Globe2,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Monitor,
  Package,
  Pencil,
  Plus,
  Search,
  Users,
  Wand2,
  X,
} from "lucide-react";
import { AdminError, CompactPager, ConfirmDialog, EmptyState, Modal, ShortcutHelp, SortableHeader, StatusBadge, ToastProvider, useListControls, useToast } from "./AdminCommon";
import { LanguageSwitcher } from "../i18n/LanguageSwitcher.jsx";
import { ThemeSwitcher } from "./ThemeSwitcher.jsx";
import { initAdminTheme } from "./theme.js";
import {
  archiveProduct,
  changePassword,
  createProductDraft,
  fetchMe,
  loadAdminProductsPage,
  loginAdmin,
  logoutAdmin,
  publishProduct,
  unpublishProduct,
} from "./adminApi";
import { clearLegacyAdminTokens } from "./adminAuth";
import { SESSION_SENTINEL } from "./authHeaders";
import { visibleNavItems } from "./accountNav";

// Applied synchronously on module evaluation (before AdminApp's first render),
// mirroring frontend/src/i18n/index.js's synchronous init — avoids a flash of
// the wrong theme while still letting ThemeSwitcher's effect take over live
// updates once mounted.
initAdminTheme();

const AssetCreatePage = lazy(() => import("./AssetPages").then((m) => ({ default: m.AssetCreatePage })));
const AssetListPage = lazy(() => import("./AssetPages").then((m) => ({ default: m.AssetListPage })));
const EnvironmentListPage = lazy(() => import("./EnvironmentPages").then((m) => ({ default: m.EnvironmentListPage })));
const OpsOverviewPage = lazy(() => import("./OpsOverviewPage").then((m) => ({ default: m.OpsOverviewPage })));
const ShowroomsPage = lazy(() => import("./ShowroomsPage").then((m) => ({ default: m.ShowroomsPage })));
const ShowroomEditorPage = lazy(() => import("./ShowroomEditorPage").then((m) => ({ default: m.ShowroomEditorPage })));
const ProductEditorPage = lazy(() => import("./ProductEditorPage").then((m) => ({ default: m.ProductEditorPage })));
const ProductVisualEditorPage = lazy(() => import("./editor/ProductVisualEditorPage").then((m) => ({ default: m.ProductVisualEditorPage })));
const AuditPage = lazy(() => import("./AuditPage").then((m) => ({ default: m.AuditPage })));
const OrganizationsPage = lazy(() => import("./AccountPages").then((m) => ({ default: m.OrganizationsPage })));
const UsersPage = lazy(() => import("./AccountPages").then((m) => ({ default: m.UsersPage })));
const PublishReviewsPage = lazy(() => import("./PublishReviewsPage").then((m) => ({ default: m.PublishReviewsPage })));

// Grouped by workflow per docs/14_ADMIN_CONSOLE_REDESIGN_PLAN.md § Shell và
// điều hướng: Công việc / Nội dung / Thư viện / Quản trị. Group order here is
// render order; item order within a group is render order within that group.
const NAV_GROUPS = ["work", "content", "library", "admin"];

const NAV_ITEMS = [
  { group: "work", kinds: ["ops-overview"], labelKey: "overview", href: "/admin", icon: LayoutDashboard },
  { group: "work", kinds: ["publish-reviews"], labelKey: "publishReviews", href: "/admin/publish-reviews", icon: ListChecks, anyPermission: ["org.content.review_publish", "system.publish.review"] },
  { group: "content", kinds: ["products-list", "product-edit", "product-visual-editor"], labelKey: "products", href: "/admin/products", icon: Package },
  { group: "content", kinds: ["showrooms-list", "showroom-editor"], labelKey: "showrooms", href: "/admin/showrooms", icon: Monitor },
  { group: "content", kinds: ["environments-list"], labelKey: "environments", href: "/admin/environments", icon: Globe2 },
  { group: "library", kinds: ["assets-list", "asset-create", "asset-upload", "asset-edit"], labelKey: "assets", href: "/admin/assets", icon: Box },
  { group: "admin", kinds: ["audit-events"], labelKey: "auditLog", href: "/admin/audit-events", icon: ClipboardList },
  { group: "admin", kinds: ["organizations-list"], labelKey: "organizations", href: "/admin/organizations", icon: Building2, anyPermission: ["system.organizations.manage"] },
  { group: "admin", kinds: ["users-list"], labelKey: "users", href: "/admin/users", icon: Users, anyPermission: ["system.users.manage", "org.users.manage"] },
];

// Admin is a desktop workspace (docs/14 § UX và visual direction) — below
// this width every route (including login) renders AdminDesktopGate instead
// of shell/content, rather than attempting a cramped mobile CRUD layout.
const DESKTOP_MIN_WIDTH_QUERY = "(min-width: 1024px)";

function AdminDesktopGate() {
  const { t } = useTranslation("admin");
  return (
    <div className="admin-desktop-gate" role="status">
      <Monitor size={40} aria-hidden="true" />
      <h1>{t("desktopGate.title")}</h1>
      <p>{t("desktopGate.description")}</p>
    </div>
  );
}

export function AdminApp({ onNavigate }) {
  const { t } = useTranslation("admin");
  const [location, setLocation] = useState(() => ({ pathname: window.location.pathname, search: window.location.search }));
  const [me, setMe] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Auth is cookie-based; children still receive a truthy adminApiKey so their
  // prop threading and truthiness guards keep working, but it carries no token.
  const adminApiKey = SESSION_SENTINEL;
  const route = useMemo(() => parseAdminRoute(location.pathname), [location.pathname]);
  const routeKey = `${location.pathname}${location.search}`;
  const navigate = (path, replace = false) => navigateTo(path, { onNavigate, setLocation, replace });
  const mainRef = useRef(null);
  const [isDesktopViewport, setIsDesktopViewport] = useState(() =>
    typeof window === "undefined" ? true : window.matchMedia(DESKTOP_MIN_WIDTH_QUERY).matches,
  );

  useEffect(() => {
    clearLegacyAdminTokens();
    let active = true;
    fetchMe()
      .then((payload) => { if (active) setMe(payload); })
      .catch(() => { if (active) setMe(null); })
      .finally(() => { if (active) setAuthChecked(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = ["product-visual-editor", "showroom-editor"].includes(route.kind) ? "hidden" : "auto";
    const handlePopState = () => { setLocation({ pathname: window.location.pathname, search: window.location.search }); onNavigate(); };
    window.addEventListener("popstate", handlePopState);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener("popstate", handlePopState); };
  }, [onNavigate, route.kind]);

  useEffect(() => {
    const media = window.matchMedia(DESKTOP_MIN_WIDTH_QUERY);
    const handleChange = (event) => setIsDesktopViewport(event.matches);
    media.addEventListener("change", handleChange);
    return () => media.removeEventListener("change", handleChange);
  }, []);

  // Move focus to the main region on every route change so screen-reader/
  // keyboard users land somewhere meaningful instead of staying on the stale
  // previous-page nav link (main is not part of the visible tab order itself
  // — tabIndex=-1 — this is a one-time programmatic focus move, not a new
  // stop for Tab).
  useEffect(() => {
    mainRef.current?.focus();
  }, [routeKey]);

  if (!isDesktopViewport) {
    return <AdminDesktopGate />;
  }

  if (!authChecked) {
    return <AdminRouteLoading label={t("routeLoading.default", "Loading…")} />;
  }

  if (!me) {
    return <AdminLoginScreen onLogin={setMe} />;
  }

  if (me.user.status === "PENDING_PASSWORD_CHANGE") {
    return <ForcedPasswordChangeScreen onChanged={setMe} onLogout={() => logoutAdmin().catch(() => {}).finally(() => setMe(null))} />;
  }

  if (route.kind === "product-visual-editor") {
    return (
      <ToastProvider>
        <Suspense fallback={<AdminRouteLoading label={t("routeLoading.productEditor")} />}>
          <ProductVisualEditorPage key={routeKey} productId={route.id} adminApiKey={adminApiKey} onNavigate={navigate} search={location.search} me={me} />
        </Suspense>
      </ToastProvider>
    );
  }

  if (route.kind === "showroom-editor") {
    return (
      <ToastProvider>
        <Suspense fallback={<AdminRouteLoading label={t("routeLoading.showroomEditor")} />}>
          <ShowroomEditorPage
            key={routeKey}
            showroomId={route.id}
            adminApiKey={adminApiKey}
            onNavigate={navigate}
            onSessionExpired={() => setMe(null)}
            me={me}
          />
        </Suspense>
      </ToastProvider>
    );
  }

  function logout() {
    logoutAdmin().catch(() => {}).finally(() => setMe(null));
  }

  function handleNavLink(href) {
    navigate(href);
    setSidebarOpen(false);
  }

  return (
    <ToastProvider>
    <div className="admin-shell">
      {sidebarOpen && (
        <div className="admin-sidebar-overlay" onClick={() => setSidebarOpen(false)} aria-hidden="true" />
      )}

      <aside className={`admin-sidebar${sidebarOpen ? " admin-sidebar--open" : ""}`}>
        <div className="admin-sidebar-brand">
          <div className="admin-sidebar-logo" aria-hidden="true">SW</div>
          <div>
            <div className="admin-sidebar-name">Showroom</div>
            <div className="admin-sidebar-sub">{t("sidebar.subtitle")}</div>
          </div>
        </div>

        <nav className="admin-sidebar-nav" aria-label={t("nav.ariaLabel")}>
          {NAV_GROUPS.map((group) => {
            const groupItems = visibleNavItems(NAV_ITEMS, me.permissions).filter((item) => item.group === group);
            if (groupItems.length === 0) return null;
            return (
              <div className="admin-sidebar-group" key={group}>
                <span className="admin-sidebar-group-label">{t(`nav.group.${group}`)}</span>
                {groupItems.map(({ kinds, labelKey, href, icon: Icon }) => {
                  const active = kinds.includes(route.kind);
                  return (
                    <button
                      key={href}
                      type="button"
                      className={`admin-sidebar-link${active ? " admin-sidebar-link--active" : ""}`}
                      onClick={() => handleNavLink(href)}
                      aria-current={active ? "page" : undefined}
                    >
                      <Icon aria-hidden="true" />
                      <span>{t(`nav.${labelKey}`)}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="admin-sidebar-footer">
          <button type="button" className="admin-sidebar-link admin-sidebar-logout" onClick={logout}>
            <LogOut aria-hidden="true" />
            <span>{t("nav.logOut")}</span>
          </button>
        </div>
      </aside>

      <div className="admin-content">
        <header className="admin-topbar">
          <button
            type="button"
            className="admin-topbar-menu"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            aria-label={sidebarOpen ? t("topbar.closeNav") : t("topbar.openNav")}
            aria-expanded={sidebarOpen}
          >
            {sidebarOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
          <h1 className="admin-topbar-title">{t(`pageTitles.${route.kind}`, { defaultValue: t("topbar.fallbackTitle") })}</h1>
          <ShortcutHelp />
          <ThemeSwitcher />
          <LanguageSwitcher />
        </header>

        <main className="admin-main" tabIndex={-1} ref={mainRef}>
          <Suspense fallback={<AdminRouteLoading />}>
          {route.kind === "ops-overview" && <OpsOverviewPage key={routeKey} adminApiKey={adminApiKey} onNavigate={navigate} />}
          {route.kind === "products-list" && <ProductListPage key={routeKey} adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} />}
          {route.kind === "product-edit" && <ProductEditorPage key={routeKey} adminApiKey={adminApiKey} mode="edit" productId={route.id} search={location.search} onNavigate={navigate} />}
          {route.kind === "showrooms-list" && <ShowroomsPage key={routeKey} adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} />}
          {route.kind === "environments-list" && <EnvironmentListPage key={routeKey} adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} />}
          {route.kind === "assets-list" && <AssetListPage key="assets" adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} routeKind={route.kind} />}
          {route.kind === "asset-create" && <AssetCreatePage key={routeKey} adminApiKey={adminApiKey} onNavigate={navigate} />}
          {route.kind === "asset-upload" && <AssetListPage key="assets" adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} routeKind={route.kind} />}
          {route.kind === "asset-edit" && <AssetListPage key="assets" adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} routeKind={route.kind} assetId={route.id} />}
          {route.kind === "audit-events" && <AuditPage key={routeKey} adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} />}
          {route.kind === "organizations-list" && <OrganizationsPage key={routeKey} adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} />}
          {route.kind === "users-list" && <UsersPage key={routeKey} adminApiKey={adminApiKey} me={me} search={location.search} onNavigate={navigate} />}
          {route.kind === "publish-reviews" && <PublishReviewsPage key={routeKey} adminApiKey={adminApiKey} me={me} search={location.search} onNavigate={navigate} />}
          {route.kind === "not-found" && <section className="admin-card"><h2>{t("notFound")}</h2></section>}
          </Suspense>
        </main>
      </div>
    </div>
    </ToastProvider>
  );
}

const PRODUCT_STATUS_VALUES = ["DRAFT", "PUBLISHED", "ARCHIVED"];

const PRODUCT_MODEL_STATE_VALUES = ["READY", "PENDING", "INVALID", "MISSING", "LEGACY", "UNLINKED"];

function resolveProductModelState(product) {
  if (product.modelAsset) return product.modelAsset.status;
  if (product.modelKey || product.modelUrl) return "LEGACY";
  return "UNLINKED";
}

const PRODUCT_PAGE_SIZE = 20;

const PRODUCT_LIST_OPTIONS = {
  searchFields: ["name", "id"],
  initialFilters: { model: "ALL" },
  filterDefs: {
    name: { sortValue: (item) => item.name ?? item.id ?? "" },
    status: { sortValue: (item) => item.status ?? "" },
    model: {
      filter: (item, value) => resolveProductModelState(item) === value,
      sortValue: (item) => resolveProductModelState(item),
    },
  },
};

function ProductListPage({ adminApiKey, search, onNavigate }) {
  const { t } = useTranslation("admin");
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loadedKey, setLoadedKey] = useState(null);
  const [error, setError] = useState(null);
  const [actionId, setActionId] = useState(null);
  const [productErrors, setProductErrors] = useState({});
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const { query, setQuery, filters, setFilters, updateFilter, sort, toggleSort, filtered: displayed } =
    useListControls(items, PRODUCT_LIST_OPTIONS);
  const toast = useToast();

  const urlParams = useMemo(() => new URLSearchParams(search), [search]);
  const statusFilter = urlParams.get("status") ?? "";
  const offset = Math.max(0, Number(urlParams.get("offset") ?? 0));
  const loading = loadedKey !== search;

  useEffect(() => {
    const controller = new AbortController();
    loadAdminProductsPage(adminApiKey, {
      limit: PRODUCT_PAGE_SIZE,
      offset,
      ...(statusFilter ? { status: statusFilter } : {}),
      signal: controller.signal,
    })
      .then(({ data, total: totalCount }) => {
        setItems(data);
        setTotal(totalCount);
        setLoadedKey(search);
        setError(null);
        setProductErrors({});
      })
      .catch((err) => {
        if (err.name !== "AbortError") { setError(err); setLoadedKey(search); }
      });
    return () => controller.abort();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- statusFilter/offset derived from search
  }, [adminApiKey, search]);

  function updateStatusFilter(value) {
    const next = new URLSearchParams(search);
    if (value) next.set("status", value); else next.delete("status");
    next.delete("offset");
    onNavigate(`/admin/products${next.size ? `?${next}` : ""}`);
  }

  function paginate(newOffset) {
    const next = new URLSearchParams(search);
    if (newOffset > 0) next.set("offset", String(newOffset)); else next.delete("offset");
    onNavigate(`/admin/products${next.size ? `?${next}` : ""}`);
  }

  function clearFilters() {
    setFilters(PRODUCT_LIST_OPTIONS.initialFilters);
    onNavigate("/admin/products");
  }

  const hasPrev = offset > 0;
  const hasNext = offset + PRODUCT_PAGE_SIZE < total;
  const rangeStart = total === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + items.length, total);
  const activeFilterCount = [statusFilter, filters.model !== "ALL" ? filters.model : ""].filter(Boolean).length;

  async function lifecycle(product, action) {
    setActionId(product.id);
    setProductErrors((current) => ({ ...current, [product.id]: null }));
    try {
      const updated = await { publish: publishProduct, unpublish: unpublishProduct, archive: archiveProduct }[action](product.id, adminApiKey);
      setItems((current) => current.map((item) => item.id === updated.id ? { ...item, status: updated.status, publishedAt: updated.publishedAt } : item));
      toast?.(t(`products.lifecycleToast.${action}`, { name: product.name }));
    } catch (err) {
      setProductErrors((current) => ({ ...current, [product.id]: err }));
    } finally {
      setActionId(null);
    }
  }

  async function confirmArchive() {
    if (!archiveTarget) return;
    const target = archiveTarget;
    setArchiveTarget(null);
    await lifecycle(target, "archive");
  }

  async function handleCreateDraft(name) {
    setActionId("new");
    setError(null);
    try {
      const created = await createProductDraft(name.trim(), adminApiKey);
      onNavigate(`/admin/products/${encodeURIComponent(created.id)}/editor`);
    } catch (err) {
      setError(err);
      setActionId(null);
    }
  }

  return (
    <section className="admin-card admin-assets-card">
      {archiveTarget && (
        <ConfirmDialog
          title={t("products.archiveDialogTitle")}
          description={t("products.archiveDialogDesc", { name: archiveTarget.name })}
          confirmLabel={t("products.archiveConfirm")}
          confirmVariant="danger"
          onConfirm={confirmArchive}
          onCancel={() => setArchiveTarget(null)}
        />
      )}
      {showCreateDialog && (
        <CreateProductDialog
          creating={actionId === "new"}
          error={actionId === "new" ? error : null}
          onConfirm={(name) => { setShowCreateDialog(false); handleCreateDraft(name); }}
          onCancel={() => setShowCreateDialog(false)}
        />
      )}

      {new URLSearchParams(search).get("message") && <p className="admin-success">{new URLSearchParams(search).get("message")}</p>}
      {loading && <p className="admin-muted">{t("products.loading")}</p>}
      {!loading && error && !showCreateDialog && <AdminError error={error} />}

      {!loading && !error && (
        <>
          <div className="admin-assets-topbar">
            <label className="admin-assets-toolbar__search">
              <span className="admin-assets-searchbox">
                <Search size={15} />
                <input
                  className="admin-list-search admin-assets-toolbar__search-input"
                  type="search"
                  placeholder={t("products.searchPlaceholder")}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </span>
            </label>
            <div className="admin-assets-toolbar__summary" aria-label={t("products.paginationSummaryAriaLabel")}>
              <span>{t("pagination.rangeOfTotal", { ns: "common", start: rangeStart, end: rangeEnd, total })}</span>
            </div>
            <CompactPager
              hasPrev={hasPrev}
              hasNext={hasNext}
              onPrev={() => paginate(Math.max(0, offset - PRODUCT_PAGE_SIZE))}
              onNext={() => paginate(offset + PRODUCT_PAGE_SIZE)}
            />
            <div className="admin-assets-actions">
              <button
                type="button"
                className="admin-assets-button admin-assets-button--primary"
                disabled={actionId === "new"}
                onClick={() => setShowCreateDialog(true)}
              >
                <Plus size={14} />
                <span className="admin-assets-button__label">{actionId === "new" ? t("products.creating") : t("products.createProductDraft")}</span>
              </button>
            </div>
          </div>

          <section className="admin-assets-filters" aria-label={t("products.filtersAriaLabel")}>
            <div className="admin-assets-filters__header">
              <strong><Filter size={14} /> {t("products.filtersHeading")}</strong>
              <button
                type="button"
                className="admin-assets-filters__clear"
                disabled={activeFilterCount === 0}
                onClick={clearFilters}
              >
                {t("products.clearFilters")}
              </button>
              <span>{t("products.activeFiltersCount", { count: activeFilterCount })}</span>
            </div>
            <div className="admin-assets-filters__grid">
              <label className="admin-assets-filter-field">
                <span>{t("products.statusLabel")}</span>
                <select className="admin-select" value={statusFilter} onChange={(event) => updateStatusFilter(event.target.value)}>
                  <option value="">{t("products.allStatuses")}</option>
                  {PRODUCT_STATUS_VALUES.map((value) => (
                    <option key={value} value={value}>{t(`status.${value}`, { ns: "common" })}</option>
                  ))}
                </select>
              </label>
              <label className="admin-assets-filter-field">
                <span>{t("products.modelLabel")}</span>
                <select className="admin-select" value={filters.model} onChange={(event) => updateFilter("model", event.target.value)}>
                  <option value="ALL">{t("products.allModels")}</option>
                  {PRODUCT_MODEL_STATE_VALUES.map((value) => (
                    <option key={value} value={value}>{t(`products.modelState.${value}`)}</option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          {displayed.length === 0 && total === 0 && (
            <EmptyState
              icon={Package}
              title={t("products.emptyNoProducts")}
              action={
                <button
                  type="button"
                  className="admin-assets-button admin-assets-button--primary"
                  disabled={actionId === "new"}
                  onClick={() => setShowCreateDialog(true)}
                >
                  <Plus size={14} />
                  {t("products.createProductDraft")}
                </button>
              }
            />
          )}
          {displayed.length === 0 && total > 0 && (
            <p className="admin-muted">{t("products.emptyNoMatch")}</p>
          )}
          {displayed.length > 0 && (
            <div className="admin-table-wrapper">
              <table className="admin-table admin-assets-table">
                <thead>
                  <tr>
                    <th>{t("products.colPreview")}</th>
                    <SortableHeader label={t("products.colName")} column="name" sort={sort} onToggle={toggleSort} />
                    <th>{t("products.colId")}</th>
                    <SortableHeader label={t("products.colStatus")} column="status" sort={sort} onToggle={toggleSort} />
                    <SortableHeader label={t("products.colModel")} column="model" sort={sort} onToggle={toggleSort} />
                    <th>{t("products.colShowroom")}</th>
                    <th aria-label={t("actions.actionsColumnLabel", { ns: "common" })} />
                  </tr>
                </thead>
                <tbody>
                  {displayed.map((product) => (
                    <Fragment key={product.id}>
                      <tr className="admin-assets-row">
                        <td className="admin-assets-image-cell"><ProductPreview product={product} /></td>
                        <td className="admin-assets-name-cell">
                          <div className="admin-assets-name-block">
                            <strong>{product.name}</strong>
                            <small>{product.id}</small>
                          </div>
                        </td>
                        <td><code>{product.id}</code></td>
                        <td><StatusBadge status={product.status} /></td>
                        <td><ProductModelBadge product={product} /></td>
                        <td>{product.status === "PUBLISHED" ? <a href={`/showroom/${encodeURIComponent(product.id)}`} target="_blank" rel="noreferrer">{t("products.openShowroom")}</a> : <span className="admin-muted">{t("products.notPublic")}</span>}</td>
                        <td className="admin-row-actions admin-row-actions--icon">
                          <button type="button" className="admin-assets-button admin-assets-button--primary admin-assets-button--icon" aria-label={t("products.openVisualEditor")} title={t("products.openVisualEditor")} onClick={() => onNavigate(`/admin/products/${encodeURIComponent(product.id)}/editor`)}><Wand2 size={14} /></button>
                          <button type="button" className="admin-assets-button admin-assets-button--ghost admin-assets-button--icon" aria-label={t("products.editProductFields")} title={t("products.editProductFields")} onClick={() => onNavigate(`/admin/products/${encodeURIComponent(product.id)}/edit`)}><Pencil size={14} /></button>
                          {product.status !== "PUBLISHED" && (
                            <button type="button" className="admin-assets-button admin-assets-button--icon" aria-label={actionId === product.id ? t("products.publishingProduct") : t("products.publishProduct")} title={actionId === product.id ? t("products.publishingProduct") : t("products.publishProduct")} disabled={actionId === product.id} onClick={() => lifecycle(product, "publish")}><Globe2 size={14} /></button>
                          )}
                          {product.status === "PUBLISHED" && (
                            <button type="button" className="admin-assets-button admin-assets-button--icon" aria-label={actionId === product.id ? t("products.unpublishingProduct") : t("products.unpublishProduct")} title={actionId === product.id ? t("products.unpublishingProduct") : t("products.unpublishProduct")} disabled={actionId === product.id} onClick={() => lifecycle(product, "unpublish")}><EyeOff size={14} /></button>
                          )}
                          {product.status !== "ARCHIVED" && (
                            <button type="button" className="admin-assets-button admin-assets-button--danger admin-assets-button--icon" aria-label={t("products.archiveProduct")} title={t("products.archiveProduct")} disabled={actionId === product.id} onClick={() => setArchiveTarget(product)}><Archive size={14} /></button>
                          )}
                        </td>
                      </tr>
                      {productErrors[product.id] && (
                        <tr className="admin-assets-row">
                          <td colSpan={7} style={{ padding: "0.25rem 0.75rem 0.5rem" }}>
                            <AdminError error={productErrors[product.id]} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function ProductPreview({ product }) {
  const { t } = useTranslation("admin");
  if (product.thumbnailUrl) {
    return (
      <div className="admin-assets-preview admin-assets-preview--ready">
        <img className="admin-assets-image-thumb" src={product.thumbnailUrl} alt="" loading="lazy" />
      </div>
    );
  }
  return (
    <div className="admin-assets-preview admin-assets-preview--empty">
      <div className="admin-assets-preview__empty" role="status" aria-label={t("products.noImage")}>
        <Package size={16} />
        <span>{t("products.noImage")}</span>
      </div>
    </div>
  );
}

function ProductModelBadge({ product }) {
  const { t } = useTranslation("admin");
  if (product.modelAsset) return <StatusBadge status={product.modelAsset.status} />;
  if (product.modelKey || product.modelUrl) return <span className="admin-badge badge--draft">{t("products.legacy")}</span>;
  return <span className="admin-muted">{t("products.unlinked")}</span>;
}


function AdminLoginScreen({ onLogin }) {
  const { t } = useTranslation("admin");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setLoading(true);
    setError(null);
    try {
      const me = await loginAdmin(username.trim(), password);
      onLogin(me);
    } catch (err) {
      if (err.status === 401) {
        setError(t("login.invalidCredentials"));
      } else if (err.status === 423) {
        setError(t("login.accountLocked"));
      } else if (err.status === 429) {
        setError(t("login.tooManyAttempts"));
      } else if (err.message) {
        setError(t("error.systemWrapped", { ns: "common", message: err.message }));
      } else {
        setError(t("login.loginFailed"));
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="admin-login-screen">
      <div className="admin-login-card">
        <div className="admin-login-brand">
          <div className="admin-login-logo" aria-hidden="true">SW</div>
          <h1>{t("login.title")}</h1>
          <p>{t("login.tagline")}</p>
        </div>
        <LanguageSwitcher />
        <form className="admin-login-form" onSubmit={handleSubmit}>
          <label className="admin-login-field">
            <span>{t("login.username")}</span>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoFocus
              placeholder="admin"
            />
          </label>
          <label className="admin-login-field">
            <span>{t("login.password")}</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              placeholder="••••••••"
            />
          </label>
          {error && <p className="admin-error" role="alert">{error}</p>}
          <button
            type="submit"
            className="admin-login-submit"
            disabled={loading || !username.trim() || !password}
          >
            {loading ? t("login.signingIn") : t("login.signIn")}
          </button>
        </form>
      </div>
    </div>
  );
}

function ForcedPasswordChangeScreen({ onChanged, onLogout }) {
  const { t } = useTranslation("admin");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const mismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;
  const canSubmit = currentPassword && newPassword.length >= 12 && newPassword === confirmPassword;

  async function handleSubmit(e) {
    e.preventDefault();
    if (!canSubmit) return;
    setLoading(true);
    setError(null);
    try {
      const me = await changePassword(currentPassword, newPassword);
      onChanged(me);
    } catch (err) {
      if (err.status === 401) {
        setError(t("changePassword.wrongCurrent"));
      } else if (err.status === 400) {
        setError(t("changePassword.policyError"));
      } else if (err.message) {
        setError(t("error.systemWrapped", { ns: "common", message: err.message }));
      } else {
        setError(t("changePassword.failed"));
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="admin-password-change-screen">
      <div className="admin-login-card">
        <div className="admin-login-brand">
          <div className="admin-login-logo" aria-hidden="true">SW</div>
          <h1>{t("changePassword.title")}</h1>
          <p>{t("changePassword.tagline")}</p>
        </div>
        <form className="admin-login-form" onSubmit={handleSubmit}>
          <label className="admin-login-field">
            <span>{t("changePassword.currentPassword")}</span>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              autoFocus
              placeholder="••••••••"
            />
          </label>
          <label className="admin-login-field">
            <span>{t("changePassword.newPassword")}</span>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              placeholder="••••••••"
            />
          </label>
          <label className="admin-login-field">
            <span>{t("changePassword.confirmPassword")}</span>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              placeholder="••••••••"
            />
          </label>
          {mismatch && <p className="admin-error" role="alert">{t("changePassword.mismatch")}</p>}
          {error && <p className="admin-error" role="alert">{error}</p>}
          <button type="submit" className="admin-login-submit" disabled={loading || !canSubmit}>
            {loading ? t("changePassword.submitting") : t("changePassword.submit")}
          </button>
          <button type="button" className="admin-sidebar-logout admin-change-password-logout" onClick={onLogout} disabled={loading}>
            {t("nav.logOut")}
          </button>
        </form>
      </div>
    </div>
  );
}

function parseAdminRoute(pathname) {
  if (pathname === "/admin") return { kind: "ops-overview" };
  if (pathname === "/admin/products") return { kind: "products-list" };
  if (pathname === "/admin/showrooms") return { kind: "showrooms-list" };
  const showroomEditor = pathname.match(/^\/admin\/showrooms\/([^/]+)\/edit$/);
  if (showroomEditor) return { kind: "showroom-editor", id: decodeURIComponent(showroomEditor[1]) };
  if (pathname === "/admin/environments") return { kind: "environments-list" };
  if (pathname === "/admin/assets") return { kind: "assets-list" };
  if (pathname === "/admin/assets/new") return { kind: "asset-create" };
  if (pathname === "/admin/assets/upload") return { kind: "asset-upload" };
  if (pathname === "/admin/audit-events") return { kind: "audit-events" };
  if (pathname === "/admin/organizations") return { kind: "organizations-list" };
  if (pathname === "/admin/users") return { kind: "users-list" };
  if (pathname === "/admin/publish-reviews") return { kind: "publish-reviews" };
  const product = pathname.match(/^\/admin\/products\/([^/]+)\/edit$/);
  if (product) return { kind: "product-edit", id: decodeURIComponent(product[1]) };
  const productEditor = pathname.match(/^\/admin\/products\/([^/]+)\/editor$/);
  if (productEditor) return { kind: "product-visual-editor", id: decodeURIComponent(productEditor[1]) };
  const asset = pathname.match(/^\/admin\/assets\/([^/]+)\/edit$/);
  if (asset) return { kind: "asset-edit", id: decodeURIComponent(asset[1]) };
  return { kind: "not-found" };
}

function AdminRouteLoading({ label }) {
  const { t } = useTranslation("admin");
  return <p className="admin-muted">{label ?? t("routeLoading.default")}</p>;
}

function navigateTo(path, { onNavigate, setLocation, replace = false }) {
  const url = new URL(path, window.location.origin);
  window.history[replace ? "replaceState" : "pushState"](null, "", url);
  setLocation({ pathname: url.pathname, search: url.search });
  onNavigate();
}

function CreateProductDialog({ creating, error, onConfirm, onCancel }) {
  const { t } = useTranslation("admin");
  const [name, setName] = useState("");
  const trimmed = name.trim();

  function handleSubmit(event) {
    event.preventDefault();
    if (!trimmed || creating) return;
    onConfirm(trimmed);
  }

  return (
    <Modal
      title={t("products.createDraftDialogTitle")}
      size="sm"
      onClose={onCancel}
      dismissable={!creating}
    >
      <p className="admin-dialog-desc">{t("products.createDraftDialogDesc")}</p>
      <form onSubmit={handleSubmit}>
        <label style={{ display: "block", marginBottom: "0.75rem" }}>
          <span style={{ display: "block", marginBottom: "0.25rem", fontSize: "0.8125rem", fontWeight: 600 }}>{t("products.productNameLabel")}</span>
          <input
            type="text"
            value={name}
            autoFocus
            placeholder={t("products.productNamePlaceholder")}
            onChange={(e) => setName(e.target.value)}
            style={{ width: "100%" }}
          />
        </label>
        {error && <AdminError error={error} />}
        <div className="admin-dialog-actions">
          <button type="button" onClick={onCancel} disabled={creating}>{t("actions.cancel", { ns: "common" })}</button>
          <button type="submit" disabled={!trimmed || creating}>
            {creating ? t("products.creating") : t("products.createDraft")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
