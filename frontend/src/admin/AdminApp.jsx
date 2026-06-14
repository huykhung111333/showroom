import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "../components/ui/Button";
import { AdminError } from "./AdminCommon";
import {
  archiveProduct,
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
import { AuditPage } from "./AuditPage";
import { ShowroomCreatePage, ShowroomListPage } from "./ShowroomPages";
import { ShowroomEditorPage } from "../showroom-v2/editor/ShowroomEditorPage";
import { RoomTemplatesPage } from "./RoomTemplatesPage";

export function AdminApp({ onNavigate }) {
  const [location, setLocation] = useState(() => ({ pathname: window.location.pathname, search: window.location.search }));
  const [adminApiKey, setAdminApiKey] = useState(getStoredAdminApiKey);
  const route = useMemo(() => parseAdminRoute(location.pathname), [location.pathname]);
  const navigate = (path, replace = false) => navigateTo(path, { onNavigate, setLocation, replace });

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    // Editor uses its own full-screen shell and must not scroll the body.
    document.body.style.overflow = route.kind === "showroom-edit" ? "hidden" : "auto";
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

  // The Showroom Editor needs a dedicated full-screen shell — it must not render
  // inside the admin dashboard layout (header + scrollable main).
  if (route.kind === "showroom-edit") {
    return <ShowroomEditorPage showroomId={route.id} adminApiKey={adminApiKey} onNavigate={navigate} />;
  }

  return <div className="admin-shell">
    <header className="admin-header"><div><div className="admin-kicker">Showroom Admin</div><h1>Content Dashboard</h1></div><div className="admin-header-actions"><button type="button" onClick={() => navigate("/admin/products")}>Products</button><button type="button" onClick={() => navigate("/admin/showrooms")}>Showrooms</button><button type="button" onClick={() => navigate("/admin/room-templates")}>Room Templates</button><button type="button" onClick={() => navigate("/admin/environments")}>Environments</button><button type="button" onClick={() => navigate("/admin/assets")}>Assets</button><button type="button" onClick={() => navigate("/admin/audit-events")}>Audit Log</button><button type="button" onClick={() => { clearStoredAdminApiKey(); setAdminApiKey(""); }}>Log out</button></div></header>
    <main className="admin-main">
      {route.kind === "products-list" && <ProductListPage adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} />}
      {route.kind === "product-new" && <ProductEditorPage adminApiKey={adminApiKey} mode="create" search={location.search} onNavigate={navigate} />}
      {route.kind === "product-edit" && <ProductEditorPage adminApiKey={adminApiKey} mode="edit" productId={route.id} search={location.search} onNavigate={navigate} />}
      {route.kind === "environments-list" && <EnvironmentListPage adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} />}
      {route.kind === "environment-new" && <EnvironmentEditorPage adminApiKey={adminApiKey} mode="create" search={location.search} onNavigate={navigate} />}
      {route.kind === "environment-edit" && <EnvironmentEditorPage adminApiKey={adminApiKey} mode="edit" environmentId={route.id} search={location.search} onNavigate={navigate} />}
      {route.kind === "assets-list" && <AssetListPage adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} />}
      {route.kind === "asset-new" && <AssetEditorPage adminApiKey={adminApiKey} mode="create" search={location.search} onNavigate={navigate} />}
      {route.kind === "asset-upload" && <AssetUploadPage adminApiKey={adminApiKey} onNavigate={navigate} />}
      {route.kind === "asset-edit" && <AssetEditorPage adminApiKey={adminApiKey} mode="edit" assetId={route.id} search={location.search} onNavigate={navigate} />}
      {route.kind === "audit-events" && <AuditPage adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} />}
      {route.kind === "showrooms-list" && <ShowroomListPage adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} />}
      {route.kind === "showroom-new" && <ShowroomCreatePage adminApiKey={adminApiKey} onNavigate={navigate} />}
      {route.kind === "room-templates" && <RoomTemplatesPage adminApiKey={adminApiKey} onNavigate={navigate} />}
      {route.kind === "not-found" && <section className="admin-card"><h2>Route not found</h2></section>}
    </main>
  </div>;
}

function ProductListPage({ adminApiKey, search, onNavigate }) {
  const [state, setState] = useState({ products: [], loading: true, actionId: null, error: null, success: null });
  useEffect(() => {
    const controller = new AbortController();
    loadAdminProducts(adminApiKey, { signal: controller.signal })
      .then((products) => setState({ products, loading: false, actionId: null, error: null, success: null }))
      .catch((error) => { if (error.name !== "AbortError") setState({ products: [], loading: false, actionId: null, error, success: null }); });
    return () => controller.abort();
  }, [adminApiKey]);

  async function lifecycle(product, action) {
    setState((current) => ({ ...current, actionId: product.id, error: null, success: null }));
    try {
      const updated = await { publish: publishProduct, unpublish: unpublishProduct, archive: archiveProduct }[action](product.id, adminApiKey);
      setState((current) => ({ ...current, products: current.products.map((item) => item.id === updated.id ? { ...item, status: updated.status, publishedAt: updated.publishedAt } : item), actionId: null, success: `${product.name} is now ${updated.status.toLowerCase()}.` }));
    } catch (error) { setState((current) => ({ ...current, actionId: null, error })); }
  }

  return <section className="admin-card">
    <div className="admin-card-header"><div><h2>Products</h2><p>Manage product content and publishing lifecycle.</p></div><Button type="button" onClick={() => onNavigate("/admin/products/new")}><Plus aria-hidden="true" />New Product</Button></div>
    {new URLSearchParams(search).get("message") && <p className="admin-success">{new URLSearchParams(search).get("message")}</p>}{state.success && <p className="admin-success">{state.success}</p>}{state.loading && <p className="admin-muted">Loading products...</p>}{state.error && <AdminError error={state.error} />}
    {!state.loading && !state.error && <div className="admin-table-wrapper"><table className="admin-table"><thead><tr><th>Name</th><th>ID</th><th>Status</th><th>Model</th><th>Showroom</th><th /></tr></thead><tbody>{state.products.map((product) => <tr key={product.id}><td>{product.name}</td><td><code>{product.id}</code></td><td><span className={`admin-status admin-status-${product.status?.toLowerCase()}`}>{product.status}</span></td><td className="admin-table-asset">{product.modelKey ?? product.modelUrl}</td><td>{product.status === "PUBLISHED" ? <a href={`/showroom/${encodeURIComponent(product.id)}`} target="_blank" rel="noreferrer">Open showroom</a> : <span className="admin-muted">Not public</span>}</td><td className="admin-row-actions"><button type="button" onClick={() => onNavigate(`/admin/products/${encodeURIComponent(product.id)}/edit`)}>Edit</button>{product.status !== "PUBLISHED" && <button type="button" disabled={state.actionId === product.id} onClick={() => lifecycle(product, "publish")}>Publish</button>}{product.status === "PUBLISHED" && <button type="button" disabled={state.actionId === product.id} onClick={() => lifecycle(product, "unpublish")}>Unpublish</button>}{product.status !== "ARCHIVED" && <button type="button" className="admin-danger-button" disabled={state.actionId === product.id} onClick={() => lifecycle(product, "archive")}>Archive</button>}</td></tr>)}</tbody></table></div>}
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
    <main className="admin-key-screen">
      <section className="admin-card admin-key-card">
        <h1>Admin Login</h1>
        <p>Enter your admin credentials to access the dashboard.</p>
        <form onSubmit={handleSubmit}>
          <label><span>Username</span><input type="text" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus /></label>
          <label><span>Password</span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
          {error && <p className="admin-error">{error}</p>}
          <button type="submit" disabled={loading || !username.trim() || !password}>{loading ? "Signing in…" : "Sign in"}</button>
        </form>
      </section>
    </main>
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
