import { Fragment, lazy, Suspense, useEffect, useMemo, useState } from "react";
import {
  Archive,
  ArrowDown,
  ArrowDownUp,
  ArrowUp,
  Box,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  EyeOff,
  Filter,
  Globe2,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Package,
  Pencil,
  Plus,
  Search,
  Wand2,
  X,
} from "lucide-react";
import { AdminError, ConfirmDialog, ShortcutHelp, StatusBadge, ToastProvider, useToast } from "./AdminCommon";
import {
  archiveProduct,
  createProductDraft,
  loadAdminProductsPage,
  loginAdmin,
  publishProduct,
  unpublishProduct,
} from "./adminApi";
import {
  clearStoredAdminApiKey,
  getStoredAdminApiKey,
  storeAdminApiKey,
} from "./adminAuth";

const AssetCreatePage = lazy(() => import("./AssetPages").then((m) => ({ default: m.AssetCreatePage })));
const AssetListPage = lazy(() => import("./AssetPages").then((m) => ({ default: m.AssetListPage })));
const EnvironmentListPage = lazy(() => import("./EnvironmentPages").then((m) => ({ default: m.EnvironmentListPage })));
const OpsOverviewPage = lazy(() => import("./OpsOverviewPage").then((m) => ({ default: m.OpsOverviewPage })));
const ShowroomsPage = lazy(() => import("./ShowroomsPage").then((m) => ({ default: m.ShowroomsPage })));
const ShowroomEditorPage = lazy(() => import("./ShowroomEditorPage").then((m) => ({ default: m.ShowroomEditorPage })));
const ProductEditorPage = lazy(() => import("./ProductEditorPage").then((m) => ({ default: m.ProductEditorPage })));
const ProductVisualEditorPage = lazy(() => import("./editor/ProductVisualEditorPage").then((m) => ({ default: m.ProductVisualEditorPage })));
const AuditPage = lazy(() => import("./AuditPage").then((m) => ({ default: m.AuditPage })));

const NAV_ITEMS = [
  { kinds: ["ops-overview"], label: "Overview", href: "/admin", icon: LayoutDashboard },
  { kinds: ["products-list", "product-edit", "product-visual-editor"], label: "Products", href: "/admin/products", icon: Package },
  { kinds: ["showrooms-list", "showroom-editor"], label: "Showrooms", href: "/admin/showrooms", icon: Monitor },
  { kinds: ["environments-list"], label: "Environments", href: "/admin/environments", icon: Globe2 },
  { kinds: ["assets-list", "asset-create", "asset-upload", "asset-edit"], label: "Assets", href: "/admin/assets", icon: Box },
  { kinds: ["audit-events"], label: "Audit Log", href: "/admin/audit-events", icon: ClipboardList },
];

const PAGE_TITLES = {
  "ops-overview": "Overview",
  "products-list": "Products",
  "product-edit": "Edit Product",
  "product-visual-editor": "Product Editor",
  "showrooms-list": "Showrooms",
  "showroom-editor": "Showroom Editor",
  "environments-list": "Environments",
  "assets-list": "Assets",
  "asset-create": "Create Asset",
  "asset-upload": "Assets",
  "asset-edit": "Assets",
  "audit-events": "Audit Log",
};

export function AdminApp({ onNavigate }) {
  const [location, setLocation] = useState(() => ({ pathname: window.location.pathname, search: window.location.search }));
  const [adminApiKey, setAdminApiKey] = useState(getStoredAdminApiKey);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const route = useMemo(() => parseAdminRoute(location.pathname), [location.pathname]);
  const routeKey = `${location.pathname}${location.search}`;
  const navigate = (path, replace = false) => navigateTo(path, { onNavigate, setLocation, replace });

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = ["product-visual-editor", "showroom-editor"].includes(route.kind) ? "hidden" : "auto";
    const handlePopState = () => { setLocation({ pathname: window.location.pathname, search: window.location.search }); onNavigate(); };
    window.addEventListener("popstate", handlePopState);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener("popstate", handlePopState); };
  }, [onNavigate, route.kind]);

  if (!adminApiKey) {
    return <AdminLoginScreen onLogin={(token) => { storeAdminApiKey(token); setAdminApiKey(token); }} />;
  }

  if (route.kind === "product-visual-editor") {
    return (
      <ToastProvider>
        <Suspense fallback={<AdminRouteLoading label="Loading product editor..." />}>
          <ProductVisualEditorPage key={routeKey} productId={route.id} adminApiKey={adminApiKey} onNavigate={navigate} search={location.search} />
        </Suspense>
      </ToastProvider>
    );
  }

  if (route.kind === "showroom-editor") {
    return (
      <ToastProvider>
        <Suspense fallback={<AdminRouteLoading label="Loading showroom editor..." />}>
          <ShowroomEditorPage
            key={routeKey}
            showroomId={route.id}
            adminApiKey={adminApiKey}
            onNavigate={navigate}
            onSessionExpired={() => { clearStoredAdminApiKey(); setAdminApiKey(""); }}
          />
        </Suspense>
      </ToastProvider>
    );
  }

  function logout() {
    clearStoredAdminApiKey();
    setAdminApiKey("");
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
            <div className="admin-sidebar-sub">Admin Panel</div>
          </div>
        </div>

        <nav className="admin-sidebar-nav" aria-label="Admin navigation">
          {NAV_ITEMS.map(({ kinds, label, href, icon: Icon }) => {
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
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="admin-sidebar-footer">
          <button type="button" className="admin-sidebar-link admin-sidebar-logout" onClick={logout}>
            <LogOut aria-hidden="true" />
            <span>Log out</span>
          </button>
        </div>
      </aside>

      <div className="admin-content">
        <header className="admin-topbar">
          <button
            type="button"
            className="admin-topbar-menu"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            aria-label={sidebarOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={sidebarOpen}
          >
            {sidebarOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
          <h1 className="admin-topbar-title">{PAGE_TITLES[route.kind] ?? "Admin"}</h1>
          <ShortcutHelp />
        </header>

        <main className="admin-main">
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
          {route.kind === "not-found" && <section className="admin-card"><h2>Route not found</h2></section>}
          </Suspense>
        </main>
      </div>
    </div>
    </ToastProvider>
  );
}

const PRODUCT_STATUS_OPTIONS = [
  { value: "DRAFT",     label: "Draft" },
  { value: "PUBLISHED", label: "Published" },
  { value: "ARCHIVED",  label: "Archived" },
];

const PRODUCT_MODEL_STATE_OPTIONS = [
  { value: "READY",    label: "Ready" },
  { value: "PENDING",  label: "Pending" },
  { value: "INVALID",  label: "Invalid" },
  { value: "MISSING",  label: "Missing" },
  { value: "LEGACY",   label: "Legacy URL" },
  { value: "UNLINKED", label: "Unlinked" },
];


const PRODUCT_LIFECYCLE_TOAST = {
  publish: "Published",
  unpublish: "Unpublished",
  archive: "Archived",
};

function resolveProductModelState(product) {
  if (product.modelAsset) return product.modelAsset.status;
  if (product.modelKey || product.modelUrl) return "LEGACY";
  return "UNLINKED";
}

const PRODUCT_PAGE_SIZE = 20;

function ProductListPage({ adminApiKey, search, onNavigate }) {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loadedKey, setLoadedKey] = useState(null);
  const [error, setError] = useState(null);
  const [actionId, setActionId] = useState(null);
  const [productErrors, setProductErrors] = useState({});
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [query, setQuery] = useState("");
  const [modelFilter, setModelFilter] = useState("ALL");
  const [sort, setSort] = useState({ key: null, direction: "asc" });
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
      .then(({ data, total: t }) => {
        setItems(data);
        setTotal(t);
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

  // Client-side search + model filter + sort within current page
  const displayed = useMemo(() => {
    let result = items;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      result = result.filter(
        (p) => (p.name ?? "").toLowerCase().includes(q) || (p.id ?? "").toLowerCase().includes(q),
      );
    }
    if (modelFilter !== "ALL") {
      result = result.filter((p) => resolveProductModelState(p) === modelFilter);
    }
    if (!sort.key) return result;
    const sortFns = {
      name:   (p) => p.name ?? p.id ?? "",
      status: (p) => p.status ?? "",
      model:  (p) => resolveProductModelState(p),
    };
    const fn = sortFns[sort.key];
    if (!fn) return result;
    const dir = sort.direction === "desc" ? -1 : 1;
    return [...result].sort((a, b) => String(fn(a)).localeCompare(String(fn(b)), undefined, { sensitivity: "base" }) * dir);
  }, [items, query, modelFilter, sort]);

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
    setModelFilter("ALL");
    onNavigate("/admin/products");
  }

  function toggleSort(key) {
    setSort((current) => {
      if (current.key !== key) return { key, direction: "asc" };
      if (current.direction === "asc") return { key, direction: "desc" };
      return { key: null, direction: "asc" };
    });
  }

  const hasPrev = offset > 0;
  const hasNext = offset + PRODUCT_PAGE_SIZE < total;
  const rangeStart = total === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + items.length, total);
  const activeFilterCount = [statusFilter, modelFilter !== "ALL" ? modelFilter : ""].filter(Boolean).length;

  async function lifecycle(product, action) {
    setActionId(product.id);
    setProductErrors((current) => ({ ...current, [product.id]: null }));
    try {
      const updated = await { publish: publishProduct, unpublish: unpublishProduct, archive: archiveProduct }[action](product.id, adminApiKey);
      setItems((current) => current.map((item) => item.id === updated.id ? { ...item, status: updated.status, publishedAt: updated.publishedAt } : item));
      toast?.(`${PRODUCT_LIFECYCLE_TOAST[action]} "${product.name}".`);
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
          title="Archive Product"
          description={`Archive "${archiveTarget.name}"? It will stay in the catalog but no longer be public.`}
          confirmLabel="Archive"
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
      {loading && <p className="admin-muted">Loading products...</p>}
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
                  placeholder="Search by name or ID (current page)..."
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </span>
            </label>
            <div className="admin-assets-toolbar__summary" aria-label="Pagination summary">
              <span>{rangeStart}–{rangeEnd} of {total}</span>
            </div>
            <div className="admin-audit-pager">
              <button
                type="button"
                className="admin-assets-button admin-assets-button--icon"
                aria-label="Previous page"
                title="Previous page"
                disabled={!hasPrev}
                onClick={() => paginate(Math.max(0, offset - PRODUCT_PAGE_SIZE))}
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                className="admin-assets-button admin-assets-button--icon"
                aria-label="Next page"
                title="Next page"
                disabled={!hasNext}
                onClick={() => paginate(offset + PRODUCT_PAGE_SIZE)}
              >
                <ChevronRight size={15} />
              </button>
            </div>
            <div className="admin-assets-actions">
              <button
                type="button"
                className="admin-assets-button admin-assets-button--primary"
                disabled={actionId === "new"}
                onClick={() => setShowCreateDialog(true)}
              >
                <Plus size={14} />
                <span className="admin-assets-button__label">{actionId === "new" ? "Creating..." : "Create Product Draft"}</span>
              </button>
            </div>
          </div>

          <section className="admin-assets-filters" aria-label="Product filters">
            <div className="admin-assets-filters__header">
              <strong><Filter size={14} /> Filters</strong>
              <button
                type="button"
                className="admin-assets-filters__clear"
                disabled={activeFilterCount === 0}
                onClick={clearFilters}
              >
                Clear
              </button>
              <span>{activeFilterCount} active</span>
            </div>
            <div className="admin-assets-filters__grid">
              <label className="admin-assets-filter-field">
                <span>Status</span>
                <select className="admin-select" value={statusFilter} onChange={(event) => updateStatusFilter(event.target.value)}>
                  <option value="">All statuses</option>
                  {PRODUCT_STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <label className="admin-assets-filter-field">
                <span>Model</span>
                <select className="admin-select" value={modelFilter} onChange={(event) => setModelFilter(event.target.value)}>
                  <option value="ALL">All models</option>
                  {PRODUCT_MODEL_STATE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
            </div>
          </section>

          {displayed.length === 0 && (
            <p className="admin-muted">
              {total === 0 ? "No products in catalog." : "No products match filters on this page."}
            </p>
          )}
          {displayed.length > 0 && (
            <div className="admin-table-wrapper">
              <table className="admin-table admin-assets-table">
                <thead>
                  <tr>
                    <th>Preview</th>
                    <ProductSortableHeader label="Name" column="name" sort={sort} onToggle={toggleSort} />
                    <th>ID</th>
                    <ProductSortableHeader label="Status" column="status" sort={sort} onToggle={toggleSort} />
                    <ProductSortableHeader label="Model" column="model" sort={sort} onToggle={toggleSort} />
                    <th>Showroom</th>
                    <th aria-label="Actions" />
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
                        <td>{product.status === "PUBLISHED" ? <a href={`/showroom/${encodeURIComponent(product.id)}`} target="_blank" rel="noreferrer">Open showroom</a> : <span className="admin-muted">Not public</span>}</td>
                        <td className="admin-row-actions admin-row-actions--icon">
                          <button type="button" className="admin-assets-button admin-assets-button--primary admin-assets-button--icon" aria-label="Open visual editor" title="Open visual editor" onClick={() => onNavigate(`/admin/products/${encodeURIComponent(product.id)}/editor`)}><Wand2 size={14} /></button>
                          <button type="button" className="admin-assets-button admin-assets-button--ghost admin-assets-button--icon" aria-label="Edit product fields" title="Edit product fields" onClick={() => onNavigate(`/admin/products/${encodeURIComponent(product.id)}/edit`)}><Pencil size={14} /></button>
                          {product.status !== "PUBLISHED" && (
                            <button type="button" className="admin-assets-button admin-assets-button--icon" aria-label={actionId === product.id ? "Publishing product" : "Publish product"} title={actionId === product.id ? "Publishing product" : "Publish product"} disabled={actionId === product.id} onClick={() => lifecycle(product, "publish")}><Globe2 size={14} /></button>
                          )}
                          {product.status === "PUBLISHED" && (
                            <button type="button" className="admin-assets-button admin-assets-button--icon" aria-label={actionId === product.id ? "Unpublishing product" : "Unpublish product"} title={actionId === product.id ? "Unpublishing product" : "Unpublish product"} disabled={actionId === product.id} onClick={() => lifecycle(product, "unpublish")}><EyeOff size={14} /></button>
                          )}
                          {product.status !== "ARCHIVED" && (
                            <button type="button" className="admin-assets-button admin-assets-button--danger admin-assets-button--icon" aria-label="Archive product" title="Archive product" disabled={actionId === product.id} onClick={() => setArchiveTarget(product)}><Archive size={14} /></button>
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
  if (product.thumbnailUrl) {
    return (
      <div className="admin-assets-preview admin-assets-preview--ready">
        <img className="admin-assets-image-thumb" src={product.thumbnailUrl} alt="" loading="lazy" />
      </div>
    );
  }
  return (
    <div className="admin-assets-preview admin-assets-preview--empty">
      <div className="admin-assets-preview__empty" role="status" aria-label="No preview image">
        <Package size={16} />
        <span>No image</span>
      </div>
    </div>
  );
}

function ProductModelBadge({ product }) {
  if (product.modelAsset) return <StatusBadge status={product.modelAsset.status} />;
  if (product.modelKey || product.modelUrl) return <span className="admin-badge badge--draft">Legacy</span>;
  return <span className="admin-muted">Unlinked</span>;
}

function ProductSortableHeader({ label, column, sort, onToggle }) {
  const active = sort.key === column;
  const direction = active ? sort.direction : null;
  const SortIcon = direction === "asc" ? ArrowUp : direction === "desc" ? ArrowDown : ArrowDownUp;
  return (
    <th aria-sort={direction === "asc" ? "ascending" : direction === "desc" ? "descending" : "none"}>
      <button
        type="button"
        className={`admin-table-sort${active ? " admin-table-sort--active" : ""}`}
        aria-pressed={active}
        title={active ? `${label}: ${direction === "asc" ? "A-Z" : "Z-A"}` : `${label}: not sorted`}
        onClick={() => onToggle(column)}
      >
        <span className="admin-table-sort__label">{label}</span>
        <span className="admin-table-sort__state">
          {direction && <span className="admin-table-sort__direction">{direction === "asc" ? "A-Z" : "Z-A"}</span>}
          <SortIcon size={14} aria-hidden="true" />
        </span>
      </button>
    </th>
  );
}

function AdminLoginScreen({ onLogin }) {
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
      const { token } = await loginAdmin(username.trim(), password);
      onLogin(token);
    } catch (err) {
      setError(err.status === 401 ? "Invalid username or password." : (err.message ?? "Login failed."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="admin-login-screen">
      <div className="admin-login-card">
        <div className="admin-login-brand">
          <div className="admin-login-logo" aria-hidden="true">SW</div>
          <h1>Admin Dashboard</h1>
          <p>Sign in to manage your showroom content.</p>
        </div>
        <form className="admin-login-form" onSubmit={handleSubmit}>
          <label className="admin-login-field">
            <span>Username</span>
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
            <span>Password</span>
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
            {loading ? "Signing in…" : "Sign in"}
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
  const product = pathname.match(/^\/admin\/products\/([^/]+)\/edit$/);
  if (product) return { kind: "product-edit", id: decodeURIComponent(product[1]) };
  const productEditor = pathname.match(/^\/admin\/products\/([^/]+)\/editor$/);
  if (productEditor) return { kind: "product-visual-editor", id: decodeURIComponent(productEditor[1]) };
  const asset = pathname.match(/^\/admin\/assets\/([^/]+)\/edit$/);
  if (asset) return { kind: "asset-edit", id: decodeURIComponent(asset[1]) };
  return { kind: "not-found" };
}

function AdminRouteLoading({ label = "Loading..." }) {
  return <p className="admin-muted">{label}</p>;
}

function navigateTo(path, { onNavigate, setLocation, replace = false }) {
  const url = new URL(path, window.location.origin);
  window.history[replace ? "replaceState" : "pushState"](null, "", url);
  setLocation({ pathname: url.pathname, search: url.search });
  onNavigate();
}

function CreateProductDialog({ creating, error, onConfirm, onCancel }) {
  const [name, setName] = useState("");
  const trimmed = name.trim();

  function handleSubmit(event) {
    event.preventDefault();
    if (!trimmed || creating) return;
    onConfirm(trimmed);
  }

  return (
    <div className="admin-modal-overlay" role="dialog" aria-modal="true" aria-label="Create Product Draft" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="admin-dialog">
        <div className="admin-dialog-inner">
          <h3 className="admin-dialog-title">Create Product Draft</h3>
          <p className="admin-dialog-desc">Enter a name for the new product. You can change it later in the editor.</p>
          <form onSubmit={handleSubmit}>
            <label style={{ display: "block", marginBottom: "0.75rem" }}>
              <span style={{ display: "block", marginBottom: "0.25rem", fontSize: "0.8125rem", fontWeight: 600 }}>Product name</span>
              <input
                type="text"
                value={name}
                autoFocus
                placeholder="e.g. Wooden Chair"
                onChange={(e) => setName(e.target.value)}
                style={{ width: "100%" }}
              />
            </label>
            {error && <AdminError error={error} />}
            <div className="admin-dialog-actions">
              <button type="button" onClick={onCancel} disabled={creating}>Cancel</button>
              <button type="submit" disabled={!trimmed || creating}>
                {creating ? "Creating..." : "Create Draft"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
