import { useEffect, useMemo, useState } from "react";
import { Box, ClipboardList, Layers, LogOut, Menu, Monitor, Package, Plus, Sun, X } from "lucide-react";
import { Button } from "../components/ui/Button";
import { AdminError, ListToolbar, Pagination, ShortcutHelp, StatusBadge, ToastProvider, useListFilter, usePagination } from "./AdminCommon";
import {
  archiveProduct,
  createProductDraft,
  loadAdminProducts,
  loginAdmin,
  publishProduct,
  unpublishProduct,
} from "./adminApi";
import {
  clearStoredAdminApiKey,
  getStoredAdminApiKey,
  storeAdminApiKey,
} from "./adminAuth";
import { EnvironmentEditorPage, EnvironmentListPage } from "./EnvironmentPages";
import { AssetEditorPage, AssetListPage, AssetUploadPage } from "./AssetPages";
import { ProductEditorPage } from "./ProductEditorPage";
import { ProductVisualEditorPage } from "./editor/ProductVisualEditorPage";
import { AuditPage } from "./AuditPage";
import { ShowroomCreatePage, ShowroomListPage } from "./ShowroomPages";
import { ShowroomEditorPage } from "../showroom-v2/editor/ShowroomEditorPage";
import { RoomTemplatesPage } from "./RoomTemplatesPage";

const NAV_ITEMS = [
  { kinds: ["products-list", "product-new", "product-edit", "product-visual-editor"], label: "Products", href: "/admin/products", icon: Package },
  { kinds: ["showrooms-list", "showroom-new"], label: "Showrooms", href: "/admin/showrooms", icon: Monitor },
  { kinds: ["room-templates"], label: "Room Templates", href: "/admin/room-templates", icon: Layers },
  { kinds: ["environments-list", "environment-new", "environment-edit"], label: "Environments", href: "/admin/environments", icon: Sun },
  { kinds: ["assets-list", "asset-new", "asset-upload", "asset-edit"], label: "Assets", href: "/admin/assets", icon: Box },
  { kinds: ["audit-events"], label: "Audit Log", href: "/admin/audit-events", icon: ClipboardList },
];

const PAGE_TITLES = {
  "products-list": "Products",
  "product-new": "New Product",
  "product-edit": "Edit Product",
  "product-visual-editor": "Product Editor",
  "environments-list": "Environments",
  "environment-new": "New Environment",
  "environment-edit": "Edit Environment",
  "assets-list": "Assets",
  "asset-new": "New Asset",
  "asset-upload": "Upload Asset",
  "asset-edit": "Edit Asset",
  "audit-events": "Audit Log",
  "showrooms-list": "Showrooms",
  "showroom-new": "New Showroom",
  "room-templates": "Room Templates",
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
    // Editor uses its own full-screen shell and must not scroll the body.
    document.body.style.overflow = (route.kind === "showroom-edit" || route.kind === "product-visual-editor") ? "hidden" : "auto";
    const handlePopState = () => { setLocation({ pathname: window.location.pathname, search: window.location.search }); onNavigate(); };
    window.addEventListener("popstate", handlePopState);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener("popstate", handlePopState); };
  }, [onNavigate, route.kind]);

  useEffect(() => {
    if (route.kind === "admin-root") {
      navigateTo("/admin/products", { onNavigate, setLocation, replace: true });
    }
  }, [route.kind, onNavigate]);

  if (!adminApiKey) {
    return <AdminLoginScreen onLogin={(token) => { storeAdminApiKey(token); setAdminApiKey(token); }} />;
  }

  // Full-screen editors must not render inside the admin dashboard layout.
  if (route.kind === "showroom-edit") {
    return (
      <ToastProvider>
        <ShowroomEditorPage key={routeKey} showroomId={route.id} adminApiKey={adminApiKey} onNavigate={navigate} />
      </ToastProvider>
    );
  }

  if (route.kind === "product-visual-editor") {
    return (
      <ToastProvider>
        <ProductVisualEditorPage key={routeKey} productId={route.id} adminApiKey={adminApiKey} onNavigate={navigate} />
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
          {route.kind === "products-list" && <ProductListPage key={routeKey} adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} />}
          {route.kind === "product-new" && <ProductEditorPage key={routeKey} adminApiKey={adminApiKey} mode="create" search={location.search} onNavigate={navigate} />}
          {route.kind === "product-edit" && <ProductEditorPage key={routeKey} adminApiKey={adminApiKey} mode="edit" productId={route.id} search={location.search} onNavigate={navigate} />}
          {route.kind === "environments-list" && <EnvironmentListPage key={routeKey} adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} />}
          {route.kind === "environment-new" && <EnvironmentEditorPage key={routeKey} adminApiKey={adminApiKey} mode="create" search={location.search} onNavigate={navigate} />}
          {route.kind === "environment-edit" && <EnvironmentEditorPage key={routeKey} adminApiKey={adminApiKey} mode="edit" environmentId={route.id} search={location.search} onNavigate={navigate} />}
          {route.kind === "assets-list" && <AssetListPage key={routeKey} adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} />}
          {route.kind === "asset-new" && <AssetEditorPage key={routeKey} adminApiKey={adminApiKey} mode="create" search={location.search} onNavigate={navigate} />}
          {route.kind === "asset-upload" && <AssetUploadPage key={routeKey} adminApiKey={adminApiKey} onNavigate={navigate} />}
          {route.kind === "asset-edit" && <AssetEditorPage key={routeKey} adminApiKey={adminApiKey} mode="edit" assetId={route.id} search={location.search} onNavigate={navigate} />}
          {route.kind === "audit-events" && <AuditPage key={routeKey} adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} />}
          {route.kind === "showrooms-list" && <ShowroomListPage key={routeKey} adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} />}
          {route.kind === "showroom-new" && <ShowroomCreatePage key={routeKey} adminApiKey={adminApiKey} onNavigate={navigate} />}
          {route.kind === "room-templates" && <RoomTemplatesPage key={routeKey} adminApiKey={adminApiKey} onNavigate={navigate} />}
          {route.kind === "not-found" && <section className="admin-card"><h2>Route not found</h2></section>}
        </main>
      </div>
    </div>
    </ToastProvider>
  );
}

const PRODUCT_STATUS_OPTIONS = [
  { value: "DRAFT",     label: "Draft" },
  { value: "PUBLISHED", label: "Published" },
  { value: "UNLISTED",  label: "Unlisted" },
  { value: "ARCHIVED",  label: "Archived" },
];

function ProductListPage({ adminApiKey, search, onNavigate }) {
  const [state, setState] = useState({ products: [], loading: true, actionId: null, error: null });
  useEffect(() => {
    const controller = new AbortController();
    loadAdminProducts(adminApiKey, { signal: controller.signal })
      .then((products) => setState({ products, loading: false, actionId: null, error: null }))
      .catch((error) => { if (error.name !== "AbortError") setState({ products: [], loading: false, actionId: null, error }); });
    return () => controller.abort();
  }, [adminApiKey]);

  const { query, setQuery, filter, setFilter, filtered } = useListFilter(
    state.products, { searchFields: ["id", "name"], filterField: "status" }
  );
  const { page, pageCount, pageItems, goTo } = usePagination(filtered, 20);

  async function lifecycle(product, action) {
    setState((current) => ({ ...current, actionId: product.id, error: null }));
    try {
      const updated = await { publish: publishProduct, unpublish: unpublishProduct, archive: archiveProduct }[action](product.id, adminApiKey);
      setState((current) => ({ ...current, products: current.products.map((item) => item.id === updated.id ? { ...item, status: updated.status, publishedAt: updated.publishedAt } : item), actionId: null }));
    } catch (error) { setState((current) => ({ ...current, actionId: null, error })); }
  }

  async function handleCreateDraft() {
    const name = prompt("Product name:");
    if (!name?.trim()) return;
    setState((current) => ({ ...current, actionId: "new", error: null }));
    try {
      const created = await createProductDraft(name.trim(), adminApiKey);
      onNavigate(`/admin/products/${encodeURIComponent(created.id)}/editor`);
    } catch (error) {
      setState((current) => ({ ...current, actionId: null, error }));
    }
  }

  return <section className="admin-card">
    <div className="admin-card-header">
      <div><h2>Products</h2><p>Manage product content and publishing lifecycle.</p></div>
      <div style={{ display: "flex", gap: "0.5rem" }}>
        <Button type="button" onClick={handleCreateDraft} disabled={state.actionId === "new"}>
          <Plus aria-hidden="true" />Create Product Draft
        </Button>
        <Button type="button" onClick={() => onNavigate("/admin/products/new")}>
          <Plus aria-hidden="true" />New Product (legacy)
        </Button>
      </div>
    </div>
    {new URLSearchParams(search).get("message") && <p className="admin-success">{new URLSearchParams(search).get("message")}</p>}
    {state.loading && <p className="admin-muted">Loading products...</p>}
    {state.error && <AdminError error={state.error} />}
    {!state.loading && !state.error && (
      <>
        <ListToolbar query={query} onQuery={setQuery} filter={filter} onFilter={setFilter} filterOptions={PRODUCT_STATUS_OPTIONS} placeholder="Search by name or ID…" />
        {filtered.length === 0 && <p className="admin-muted">No products found.</p>}
        {filtered.length > 0 && (
          <div className="admin-table-wrapper">
            <table className="admin-table">
              <thead><tr><th>Name</th><th>ID</th><th>Status</th><th>Model</th><th>Showroom</th><th /></tr></thead>
              <tbody>
                {pageItems.map((product) => (
                  <tr key={product.id}>
                    <td>{product.name}</td>
                    <td><code>{product.id}</code></td>
                    <td><StatusBadge status={product.status} /></td>
                    <td className="admin-table-asset">{product.modelKey ?? product.modelUrl}</td>
                    <td>{product.status === "PUBLISHED" ? <a href={`/showroom/${encodeURIComponent(product.id)}`} target="_blank" rel="noreferrer">Open showroom</a> : <span className="admin-muted">Not public</span>}</td>
                    <td className="admin-row-actions">
                      <button type="button" onClick={() => onNavigate(`/admin/products/${encodeURIComponent(product.id)}/editor`)}>Visual Editor</button>
                      <button type="button" onClick={() => onNavigate(`/admin/products/${encodeURIComponent(product.id)}/edit`)}>Edit</button>
                      {product.status !== "PUBLISHED" && <button type="button" disabled={state.actionId === product.id} onClick={() => lifecycle(product, "publish")}>Publish</button>}
                      {product.status === "PUBLISHED" && <button type="button" disabled={state.actionId === product.id} onClick={() => lifecycle(product, "unpublish")}>Unpublish</button>}
                      {product.status !== "ARCHIVED" && <button type="button" className="admin-danger-button" disabled={state.actionId === product.id} onClick={() => lifecycle(product, "archive")}>Archive</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination page={page} pageCount={pageCount} goTo={goTo} />
          </div>
        )}
      </>
    )}
  </section>;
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
  if (pathname === "/admin") return { kind: "admin-root" };
  if (pathname === "/admin/products") return { kind: "products-list" };
  if (pathname === "/admin/products/new") return { kind: "product-new" };
  if (pathname === "/admin/environments") return { kind: "environments-list" };
  if (pathname === "/admin/environments/new") return { kind: "environment-new" };
  if (pathname === "/admin/assets") return { kind: "assets-list" };
  if (pathname === "/admin/assets/new") return { kind: "asset-new" };
  if (pathname === "/admin/assets/upload") return { kind: "asset-upload" };
  if (pathname === "/admin/audit-events") return { kind: "audit-events" };
  if (pathname === "/admin/showrooms") return { kind: "showrooms-list" };
  if (pathname === "/admin/showrooms/new") return { kind: "showroom-new" };
  if (pathname === "/admin/room-templates") return { kind: "room-templates" };
  const showroom = pathname.match(/^\/admin\/showrooms\/([^/]+)\/edit$/);
  if (showroom) return { kind: "showroom-edit", id: decodeURIComponent(showroom[1]) };
  const product = pathname.match(/^\/admin\/products\/([^/]+)\/edit$/);
  if (product) return { kind: "product-edit", id: decodeURIComponent(product[1]) };
  const productEditor = pathname.match(/^\/admin\/products\/([^/]+)\/editor$/);
  if (productEditor) return { kind: "product-visual-editor", id: decodeURIComponent(productEditor[1]) };
  const environment = pathname.match(/^\/admin\/environments\/([^/]+)\/edit$/);
  if (environment) return { kind: "environment-edit", id: decodeURIComponent(environment[1]) };
  const asset = pathname.match(/^\/admin\/assets\/([^/]+)\/edit$/);
  if (asset) return { kind: "asset-edit", id: decodeURIComponent(asset[1]) };
  return { kind: "not-found" };
}

function navigateTo(path, { onNavigate, setLocation, replace = false }) {
  const url = new URL(path, window.location.origin);
  window.history[replace ? "replaceState" : "pushState"](null, "", url);
  setLocation({ pathname: url.pathname, search: url.search });
  onNavigate();
}
