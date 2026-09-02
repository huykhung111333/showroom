import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import "./admin.css";
import {
  Box,
  Building2,
  Check,
  ClipboardList,
  Eye,
  EyeOff,
  Globe2,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Megaphone,
  Menu,
  Monitor,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import { ListLoadingState, ShortcutHelp, ToastProvider } from "./AdminCommon";
import { LanguageSwitcher } from "../i18n/LanguageSwitcher.jsx";
import { ADMIN_BRAND, useDocumentTitle } from "../metadata/documentTitle.js";
import { ThemeSwitcher } from "./ThemeSwitcher.jsx";
import { initAdminTheme } from "./theme.js";
import { changePassword, fetchMe, loginAdmin, logoutAdmin } from "./adminApi";
import { clearLegacyAdminTokens } from "./adminAuth";
import { SESSION_SENTINEL } from "./authHeaders";
import { getCsrfToken } from "./csrfToken.js";
import { visibleNavItems } from "./accountNav";
import { AdminProfileMenu } from "./AdminProfileMenu.jsx";
import { OrganizationsPage, UsersPage } from "./AccountPages.jsx";
import { ADMIN_SIDEBAR_MODES, readAdminSidebarMode, writeAdminSidebarMode } from "./sidebarPreference.js";
import { SHOWROOM_EDITOR_VIEWPORT_QUERY } from "./showroomEditorViewport.js";
import { ADMIN_ROUTE_TITLE_KEYS } from "./adminDocumentTitles.js";
import { clearAdminListCache } from "./primitives/adminListCache.js";
import { fetchPublishedReleaseNotes } from "../public/publicApi.js";
import { ReleaseNotesDialog } from "../release-notes/ReleaseNotesDialog.jsx";

// Applied synchronously on module evaluation (before AdminApp's first render),
// mirroring frontend/src/i18n/index.js's synchronous init — avoids a flash of
// the wrong theme while still letting ThemeSwitcher's effect take over live
// updates once mounted.
initAdminTheme();

const loadProductListPage = () => import("./ProductsPage");
const loadShowroomsPage = () => import("./ShowroomsPage");
const loadEnvironmentListPage = () => import("./EnvironmentPages");
const loadAssetListPage = () => import("./AssetPages");
const ProductListPage = lazy(() => loadProductListPage().then((m) => ({ default: m.ProductListPage })));
const AssetCreatePage = lazy(() => import("./AssetPages").then((m) => ({ default: m.AssetCreatePage })));
const AssetListPage = lazy(() => loadAssetListPage().then((m) => ({ default: m.AssetListPage })));
const EnvironmentListPage = lazy(() => loadEnvironmentListPage().then((m) => ({ default: m.EnvironmentListPage })));
const OpsOverviewPage = lazy(() => import("./OpsOverviewPage").then((m) => ({ default: m.OpsOverviewPage })));
const ShowroomsPage = lazy(() => loadShowroomsPage().then((m) => ({ default: m.ShowroomsPage })));
const ShowroomEditorPage = lazy(() => import("./ShowroomEditorPage").then((m) => ({ default: m.ShowroomEditorPage })));
const ProductEditorPage = lazy(() => import("./ProductEditorPage").then((m) => ({ default: m.ProductEditorPage })));
const ProductVisualEditorPage = lazy(() => import("./editor/ProductVisualEditorPage").then((m) => ({ default: m.ProductVisualEditorPage })));
const AuditPage = lazy(() => import("./AuditPage").then((m) => ({ default: m.AuditPage })));
const PublishReviewsPage = lazy(() => import("./PublishReviewsPage").then((m) => ({ default: m.PublishReviewsPage })));
const CommunityModerationPage = lazy(() => import("./CommunityModerationPage").then((m) => ({ default: m.CommunityModerationPage })));
const ReleaseNotesPage = lazy(() => import("./ReleaseNotesPage").then((m) => ({ default: m.ReleaseNotesPage })));
const StaffProfilePage = lazy(() => import("./ProfilePage").then((m) => ({ default: m.StaffProfilePage })));
const SecurityPage = lazy(() => import("../account/SecurityPage.jsx").then((m) => ({ default: m.SecurityPage })));

// Grouped by workflow per docs/DECISIONS.md: Work, Content, Library and Admin.
// Group order here is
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
  { group: "admin", kinds: ["community"], labelKey: "community", href: "/admin/community", icon: ShieldAlert, anyPermission: ["system.users.manage"] },
  { group: "admin", kinds: ["release-notes"], labelKey: "releaseNotes", href: "/admin/release-notes", icon: Megaphone, anyPermission: ["system.release_notes.manage"] },
  { group: "admin", kinds: ["organizations-list"], labelKey: "organizations", href: "/admin/organizations", icon: Building2, anyPermission: ["system.organizations.manage"] },
  { group: "admin", kinds: ["users-list"], labelKey: "users", href: "/admin/users", icon: Users, anyPermission: ["system.users.manage", "org.users.manage"] },
];

// Admin is a desktop workspace (docs/DECISIONS.md) — below
// this width every route (including login) renders AdminDesktopGate instead
// of shell/content, rather than attempting a cramped mobile CRUD layout.
const DESKTOP_MIN_WIDTH_QUERY = "(min-width: 1024px)";
const AUTH_RETRY_MIN_VISIBLE_MS = 650;
const ADMIN_RELEASE = import.meta.env.VITE_SENTRY_RELEASE?.trim() || "v0.0.0";
let adminReleaseNotesAcknowledged = false;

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

function ShowroomEditorViewportGate() {
  const { t } = useTranslation("showroomEditor");
  return (
    <div className="admin-desktop-gate" role="status" aria-live="polite">
      <Monitor size={40} aria-hidden="true" />
      <h1>{t("viewportGate.title")}</h1>
      <p>{t("viewportGate.description")}</p>
    </div>
  );
}

export function AdminApp({ location, navigate }) {
  const { t } = useTranslation("admin");
  const { t: tAccount } = useTranslation("account");
  const [me, setMe] = useState(null);
  const [authStatus, setAuthStatus] = useState("checking");
  const [authProbeNonce, setAuthProbeNonce] = useState(0);
  const [authCheckSlow, setAuthCheckSlow] = useState(false);
  const [authRetryCount, setAuthRetryCount] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarMode, setSidebarMode] = useState(readAdminSidebarMode);
  const [isSidebarHovered, setIsSidebarHovered] = useState(false);
  const [isSidebarFocusWithin, setIsSidebarFocusWithin] = useState(false);
  // Auth is cookie-based; children still receive a truthy adminApiKey so their
  // prop threading and truthiness guards keep working, but it carries no token.
  const adminApiKey = SESSION_SENTINEL;
  const route = useMemo(() => parseAdminRoute(location.pathname), [location.pathname]);
  const routeKey = `${location.pathname}${location.search}`;
  const [entityDocumentTitle, setEntityDocumentTitle] = useState({ routeKey: null, name: null });
  const handleDocumentTitleChange = useCallback((name) => {
    setEntityDocumentTitle({ routeKey, name: name || null });
  }, [routeKey]);
  const routeTitleKey = ADMIN_ROUTE_TITLE_KEYS[route.kind] ?? ADMIN_ROUTE_TITLE_KEYS["not-found"];
  const currentEntityName = entityDocumentTitle.routeKey === routeKey
    ? entityDocumentTitle.name
    : null;
  const pageTitle = authStatus === "checking"
    ? t("documentTitles.loading")
    : authStatus !== "authenticated" || !me
      ? t("documentTitles.login")
      : me.user.status === "PENDING_PASSWORD_CHANGE"
        ? t("documentTitles.changePassword")
        : currentEntityName
          ? t("documentTitles.editEntity", { name: currentEntityName })
          : t(`documentTitles.${routeTitleKey}`);
  useDocumentTitle({ pageTitle, brand: ADMIN_BRAND });
  const mainRef = useRef(null);
  const handleProfileUpdated = useCallback((payload) => {
    setMe((current) => current ? { ...current, ...payload, user: { ...current.user, ...payload.user } } : current);
  }, []);
  const handleProfileSessionExpired = useCallback(() => {
    clearAdminListCache();
    setMe(null);
    setAuthStatus("anonymous");
  }, []);
  const handleAuthRetry = useCallback(() => {
    setAuthCheckSlow(false);
    setAuthRetryCount((value) => value + 1);
    setAuthStatus("checking");
    setAuthProbeNonce((value) => value + 1);
  }, []);
  const [isDesktopViewport, setIsDesktopViewport] = useState(() =>
    typeof window === "undefined" ? true : window.matchMedia(DESKTOP_MIN_WIDTH_QUERY).matches,
  );
  const [isShowroomEditorViewport, setIsShowroomEditorViewport] = useState(() =>
    typeof window === "undefined" ? true : window.matchMedia(SHOWROOM_EDITOR_VIEWPORT_QUERY).matches,
  );

  useEffect(() => {
    clearLegacyAdminTokens();
    let active = true;
    let settleTimeoutId;
    const startedAt = performance.now();
    const settle = (callback) => {
      const minimumVisibleMs = authProbeNonce > 0 ? AUTH_RETRY_MIN_VISIBLE_MS : 0;
      const remainingMs = Math.max(0, minimumVisibleMs - (performance.now() - startedAt));
      if (remainingMs === 0) {
        callback();
        return;
      }
      settleTimeoutId = window.setTimeout(() => {
        if (active) callback();
      }, remainingMs);
    };
    fetchMe()
      .then((payload) => {
        if (!active) return;
        settle(() => {
          setMe(payload);
          setAuthRetryCount(0);
          setAuthStatus("authenticated");
        });
      })
      .catch((error) => {
        if (!active) return;
        settle(() => {
          setMe(null);
          setAuthStatus(error?.status === 401 ? "anonymous" : error?.status === 403 ? "forbidden" : "error");
        });
      });
    return () => {
      active = false;
      window.clearTimeout(settleTimeoutId);
    };
  }, [authProbeNonce]);

  useEffect(() => {
    if (authStatus !== "checking") return undefined;
    const timeoutId = window.setTimeout(() => setAuthCheckSlow(true), 6000);
    return () => window.clearTimeout(timeoutId);
  }, [authStatus, authProbeNonce]);

  useEffect(() => {
    const previousBodyOverflow = document.body.style.overflow;
    const previousRootOverflow = document.documentElement.style.overflow;
    const previousRootScrollbarGutter = document.documentElement.style.scrollbarGutter;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    document.documentElement.style.scrollbarGutter = "auto";
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousRootOverflow;
      document.documentElement.style.scrollbarGutter = previousRootScrollbarGutter;
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia(DESKTOP_MIN_WIDTH_QUERY);
    const handleChange = (event) => setIsDesktopViewport(event.matches);
    media.addEventListener("change", handleChange);
    return () => media.removeEventListener("change", handleChange);
  }, []);

  useEffect(() => {
    const media = window.matchMedia(SHOWROOM_EDITOR_VIEWPORT_QUERY);
    const handleChange = (event) => setIsShowroomEditorViewport(event.matches);
    media.addEventListener("change", handleChange);
    return () => media.removeEventListener("change", handleChange);
  }, []);

  // Move focus only when the page itself changes. List sort/filter/pagination
  // updates share the same pathname and must keep the invoking control focused
  // instead of moving the main scrollport into view.
  useEffect(() => {
    mainRef.current?.focus();
  }, [location.pathname]);

  // Keep the sibling catalog chunk warm after authentication without keeping
  // two route trees mounted.  The next switch can therefore render its cached
  // list response inside the same viewport shell instead of showing a lazy
  // route fallback.
  useEffect(() => {
    if (authStatus !== "authenticated") return;
    Promise.all([loadProductListPage(), loadShowroomsPage(), loadEnvironmentListPage(), loadAssetListPage()]).catch(() => {});
  }, [authStatus]);

  if (!isDesktopViewport) {
    return <AdminDesktopGate />;
  }

  if (route.kind === "showroom-editor" && !isShowroomEditorViewport) {
    return <ShowroomEditorViewportGate />;
  }

  if (authStatus === "checking") {
    return (
      <AdminAuthCheckingScreen
        isSlow={authCheckSlow}
        onRetry={handleAuthRetry}
      />
    );
  }

  if (authStatus === "error" || authStatus === "forbidden") {
    return (
      <AdminAuthErrorScreen
        kind={authStatus}
        retryCount={authRetryCount}
        onRetry={handleAuthRetry}
        onContinue={() => {
          if (authStatus === "forbidden") {
            navigate("/account");
            return;
          }
          setAuthStatus("anonymous");
        }}
      />
    );
  }

  if (authStatus === "anonymous" || !me) {
    return (
      <AdminLoginScreen
        onLogin={(payload) => {
          setMe(payload);
          setAuthStatus("authenticated");
        }}
      />
    );
  }

  if (me.user.status === "PENDING_PASSWORD_CHANGE") {
    return (
      <ForcedPasswordChangeScreen
        onChanged={setMe}
        onLogout={() => logoutAdmin().catch(() => {}).finally(handleProfileSessionExpired)}
      />
    );
  }

  if (route.kind === "product-visual-editor") {
    return (
      <ToastProvider>
        <Suspense fallback={<AdminRouteLoading label={t("routeLoading.productEditor")} />}>
          <ProductVisualEditorPage
            key={routeKey}
            productId={route.id}
            adminApiKey={adminApiKey}
            onDocumentTitleChange={handleDocumentTitleChange}
            onNavigate={navigate}
            search={location.search}
            me={me}
          />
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
            onDocumentTitleChange={handleDocumentTitleChange}
            onNavigate={navigate}
            onSessionExpired={handleProfileSessionExpired}
            me={me}
          />
        </Suspense>
      </ToastProvider>
    );
  }

  function logout() {
    logoutAdmin().catch(() => {}).finally(handleProfileSessionExpired);
  }

  function handleNavLink(href) {
    navigate(href);
    setSidebarOpen(false);
  }

  const isSidebarRail = sidebarMode === ADMIN_SIDEBAR_MODES.RAIL;
  const isSidebarPeekOpen = isSidebarRail && (isSidebarHovered || isSidebarFocusWithin);

  function toggleSidebarMode() {
    const nextMode = isSidebarRail ? ADMIN_SIDEBAR_MODES.EXPANDED : ADMIN_SIDEBAR_MODES.RAIL;
    setSidebarMode(nextMode);
    writeAdminSidebarMode(nextMode);
    if (nextMode === ADMIN_SIDEBAR_MODES.EXPANDED) {
      setIsSidebarHovered(false);
      setIsSidebarFocusWithin(false);
    }
  }

  return (
    <ToastProvider>
    <AdminReleaseNotesModal />
    <a className="admin-skip-link" href="#admin-main">{t("topbar.skipToContent")}</a>
    <div className="admin-shell" data-sidebar-mode={sidebarMode}>
      {sidebarOpen && (
        <div className="admin-sidebar-overlay" onClick={() => setSidebarOpen(false)} aria-hidden="true" />
      )}

      <div
        className={`admin-sidebar-slot${isSidebarRail ? " admin-sidebar-slot--rail" : ""}${isSidebarPeekOpen ? " admin-sidebar-slot--peek" : ""}`}
        onMouseEnter={() => isSidebarRail && setIsSidebarHovered(true)}
        onMouseLeave={() => isSidebarRail && setIsSidebarHovered(false)}
        onFocusCapture={() => isSidebarRail && setIsSidebarFocusWithin(true)}
        onBlurCapture={(event) => {
          if (isSidebarRail && !event.currentTarget.contains(event.relatedTarget)) {
            setIsSidebarFocusWithin(false);
          }
        }}
      >
      <aside className={`admin-sidebar${sidebarOpen ? " admin-sidebar--open" : ""}${isSidebarRail ? " admin-sidebar--rail" : ""}${isSidebarPeekOpen ? " admin-sidebar--peek" : ""}`}>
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
                {groupItems.map(({ kinds, labelKey, labelNamespace, href, icon: Icon }) => {
                  const active = kinds.includes(route.kind);
                  const label = labelNamespace === "account" ? tAccount("security.nav") : t(`nav.${labelKey}`);
                  return (
                    <button
                      key={href}
                      type="button"
                      className={`admin-sidebar-link${active ? " admin-sidebar-link--active" : ""}`}
                      onClick={() => handleNavLink(href)}
                      aria-current={active ? "page" : undefined}
                      aria-label={label}
                      title={isSidebarRail ? label : undefined}
                    >
                      <Icon aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="admin-sidebar-footer">
          <AdminProfileMenu
            currentRoute={route.kind}
            onNavigate={handleNavLink}
            profileLabel={t("nav.profile")}
            securityLabel={tAccount("security.nav")}
            user={me.user}
          />
          <div className="admin-sidebar-footer__actions">
            <button type="button" className="admin-sidebar-link admin-sidebar-logout" onClick={logout} aria-label={t("nav.logOut")} title={isSidebarRail ? t("nav.logOut") : undefined}>
              <LogOut aria-hidden="true" />
              <span>{t("nav.logOut")}</span>
            </button>
            <button
              type="button"
              className="admin-sidebar-mode-toggle"
              onClick={toggleSidebarMode}
              aria-label={isSidebarRail ? t("sidebar.expand") : t("sidebar.collapse")}
              title={isSidebarRail ? t("sidebar.expand") : t("sidebar.collapse")}
            >
              {isSidebarRail ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
            </button>
          </div>
        </div>
      </aside>
      </div>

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
          <div className="admin-topbar-context">
            {route.kind === "ops-overview" ? (
              <span className="admin-topbar-title">{t("pageTitles.ops-overview")}</span>
            ) : (
              <h1 className="admin-topbar-title">{route.kind === "security" ? tAccount("security.title") : t(`pageTitles.${route.kind}`, { defaultValue: t("topbar.fallbackTitle") })}</h1>
            )}
            <ShortcutHelp />
          </div>
          <div className="admin-topbar-utilities">
            <span className="admin-topbar-version" title={t("topbar.version", { version: ADMIN_RELEASE })} aria-label={t("topbar.version", { version: ADMIN_RELEASE })}>
              {ADMIN_RELEASE}
            </span>
            <ThemeSwitcher />
            <LanguageSwitcher />
          </div>
        </header>

        <main className="admin-main" id="admin-main" tabIndex={-1} ref={mainRef}>
          <Suspense fallback={<AdminRouteLoading />}>
          {route.kind === "ops-overview" && <OpsOverviewPage adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} permissions={me.permissions} />}
          {route.kind === "products-list" && <ProductListPage adminApiKey={adminApiKey} cacheScope={me.user.id} search={location.search} onNavigate={navigate} />}
          {route.kind === "showrooms-list" && <ShowroomsPage adminApiKey={adminApiKey} cacheScope={me.user.id} search={location.search} onNavigate={navigate} />}
          {route.kind === "product-edit" && (
            <ProductEditorPage
              key={routeKey}
              adminApiKey={adminApiKey}
              mode="edit"
              productId={route.id}
              search={location.search}
              onDocumentTitleChange={handleDocumentTitleChange}
              onNavigate={navigate}
            />
          )}
          {route.kind === "environments-list" && <EnvironmentListPage adminApiKey={adminApiKey} cacheScope={me.user.id} search={location.search} onNavigate={navigate} />}
          {route.kind === "assets-list" && <AssetListPage key="assets" adminApiKey={adminApiKey} cacheScope={me.user.id} search={location.search} onNavigate={navigate} routeKind={route.kind} />}
          {route.kind === "asset-create" && <AssetCreatePage key={routeKey} adminApiKey={adminApiKey} listSearch={location.search} onNavigate={navigate} />}
          {route.kind === "asset-upload" && <AssetListPage key="assets" adminApiKey={adminApiKey} cacheScope={me.user.id} search={location.search} onNavigate={navigate} routeKind={route.kind} />}
          {route.kind === "asset-edit" && <AssetListPage key="assets" adminApiKey={adminApiKey} cacheScope={me.user.id} search={location.search} onNavigate={navigate} routeKind={route.kind} assetId={route.id} />}
          {route.kind === "audit-events" && <AuditPage adminApiKey={adminApiKey} search={location.search} onNavigate={navigate} />}
          {route.kind === "release-notes" && <ReleaseNotesPage adminApiKey={adminApiKey} />}
          {["organizations-list", "users-list"].includes(route.kind) && (
            <AccountRoutePages
              routeKind={route.kind}
              adminApiKey={adminApiKey}
              me={me}
              search={location.search}
              onNavigate={navigate}
            />
          )}
          {route.kind === "publish-reviews" && <PublishReviewsPage adminApiKey={adminApiKey} me={me} search={location.search} onNavigate={navigate} />}
          {route.kind === "community" && <CommunityModerationPage adminApiKey={adminApiKey} />}
          {route.kind === "profile" && <StaffProfilePage key={routeKey} me={me} onProfileUpdated={handleProfileUpdated} onSessionExpired={handleProfileSessionExpired} />}
          {route.kind === "security" && <SecurityPage key={routeKey} csrfTokenProvider={getCsrfToken} email={me?.user?.email} onProfileUpdated={handleProfileUpdated} onSignedOut={handleProfileSessionExpired} variant="admin" />}
          {route.kind === "not-found" && <section className="admin-card"><h2>{t("notFound")}</h2></section>}
          </Suspense>
        </main>
      </div>
    </div>
    </ToastProvider>
  );
}

function AdminReleaseNotesModal() {
  const { t } = useTranslation("admin");
  const [notes, setNotes] = useState([]);
  const [open, setOpen] = useState(!adminReleaseNotesAcknowledged);

  useEffect(() => {
    if (adminReleaseNotesAcknowledged) return undefined;
    const controller = new AbortController();
    fetchPublishedReleaseNotes({ signal: controller.signal, query: new URLSearchParams({ limit: "100", offset: "0" }) })
      .then(async (catalog) => {
        const releaseNotes = import.meta.env.DEV && import.meta.env.VITE_E2E !== "true"
          ? (await import("../release-notes/developmentReleaseNote.js")).withDevelopmentReleaseNote(catalog.data)
          : catalog.data;
        if (controller.signal.aborted) return;
        setNotes(releaseNotes);
        setOpen(releaseNotes.length > 0);
      })
      .catch(() => setOpen(false));
    return () => controller.abort();
  }, []);

  return (
    <ReleaseNotesDialog
      labels={{
        eyebrow: t("releaseNotes.modalEyebrow"),
        title: t("releaseNotes.modalTitle"),
        latest: t("releaseNotes.modalLatest"),
        history: t("releaseNotes.modalHistory"),
        showHistory: t("releaseNotes.modalShowHistory"),
        hideHistory: t("releaseNotes.modalHideHistory"),
        close: t("releaseNotes.modalClose"),
        acknowledge: t("releaseNotes.modalAcknowledge"),
      }}
      notes={notes}
      onClose={() => {
        adminReleaseNotesAcknowledged = true;
        setOpen(false);
      }}
      open={open}
      variant="admin"
    />
  );
}

function AccountRoutePages({ routeKind, adminApiKey, me, search, onNavigate }) {
  const permissions = new Set(me.permissions ?? []);
  const organizationActive = routeKind === "organizations-list";
  const userActive = routeKind === "users-list";
  const mountOrganizations = organizationActive || permissions.has("system.organizations.manage");
  const mountUsers = userActive
    || permissions.has("system.users.manage")
    || permissions.has("org.users.manage");

  return (
    <>
      {mountOrganizations && (
        <div className="admin-account-route-panel" hidden={!organizationActive}>
          <OrganizationsPage
            adminApiKey={adminApiKey}
            search={organizationActive ? search : ""}
            onNavigate={onNavigate}
          />
        </div>
      )}
      {mountUsers && (
        <div className="admin-account-route-panel" hidden={!userActive}>
          <UsersPage
            adminApiKey={adminApiKey}
            me={me}
            search={userActive ? search : ""}
            onNavigate={onNavigate}
          />
        </div>
      )}
    </>
  );
}

function AdminAuthToolbar() {
  return (
    <div className="admin-auth-toolbar">
      <ThemeSwitcher />
      <LanguageSwitcher />
    </div>
  );
}

function AdminAuthCheckingScreen({ isSlow, onRetry }) {
  const { t } = useTranslation("admin");
  return (
    <div className="admin-login-screen admin-auth-journey">
      <AdminAuthToolbar />
      <section
        className="admin-auth-state admin-auth-state--checking"
        aria-labelledby="admin-auth-checking-title"
        aria-describedby="admin-auth-checking-description"
        aria-live="polite"
        aria-busy="true"
      >
        <div className="admin-auth-state__icon admin-auth-state__icon--checking">
          <ShieldCheck aria-hidden="true" />
        </div>
        <p className="admin-auth-state__eyebrow">{t("authState.checkingEyebrow")}</p>
        <h1 id="admin-auth-checking-title">
          {t(isSlow ? "authState.slowTitle" : "authState.checkingTitle")}
        </h1>
        <p id="admin-auth-checking-description" className="admin-auth-state__description">
          {t(isSlow ? "authState.slowDescription" : "authState.checkingDescription")}
        </p>
        <div className="admin-auth-progress" aria-hidden="true"><span /></div>
        {isSlow ? (
          <div className="admin-auth-state__slow">
            <TriangleAlert aria-hidden="true" />
            <span>{t("authState.nextStep")}</span>
            <button type="button" className="admin-auth-secondary" onClick={onRetry}>
              <RefreshCw aria-hidden="true" />
              {t("authState.retry")}
            </button>
          </div>
        ) : (
          <p className="admin-auth-state__hint">{t("authState.checkingHint")}</p>
        )}
      </section>
      <p className="admin-auth-journey__brand" aria-hidden="true">SHOWROOM / OPERATIONS</p>
    </div>
  );
}

function AdminAuthErrorScreen({ kind, retryCount, onRetry, onContinue }) {
  const { t } = useTranslation("admin");
  const forbidden = kind === "forbidden";
  const StateIcon = forbidden ? ShieldAlert : WifiOff;
  return (
    <div className="admin-login-screen admin-auth-journey">
      <AdminAuthToolbar />
      <section className="admin-auth-state admin-auth-state--error" aria-labelledby="admin-auth-state-title">
        <div className="admin-auth-state__icon admin-auth-state__icon--error">
          <StateIcon aria-hidden="true" />
        </div>
        <p className="admin-auth-state__eyebrow">
          {t(forbidden ? "authState.customerEyebrow" : "authState.unavailableEyebrow")}
        </p>
        <h1 id="admin-auth-state-title">
          {t(forbidden ? "authState.customerTitle" : "authState.unavailableTitle")}
        </h1>
        <p className="admin-auth-state__description" role="alert">
          {t(forbidden ? "authState.customerDescription" : "authState.unavailableDescription")}
        </p>
        {!forbidden && retryCount > 0 && (
          <p className="admin-auth-state__attempt" role="status">
            <RefreshCw aria-hidden="true" />
            {t("authState.retryFailed")}
          </p>
        )}
        <div className="admin-auth-state__next-step">
          <span>{t("authState.nextStepLabel")}</span>
          <p>{t(forbidden ? "authState.customerNextStep" : "authState.nextStep")}</p>
        </div>
        <div className="admin-auth-state__actions">
          <button
            type="button"
            className="admin-login-submit"
            onClick={forbidden ? onContinue : onRetry}
          >
            {forbidden ? <ShieldAlert aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
            {t(forbidden ? "authState.openAccount" : "authState.retry")}
          </button>
          <button
            type="button"
            className="admin-auth-secondary"
            onClick={forbidden ? onRetry : onContinue}
          >
            {t(forbidden ? "authState.retry" : "authState.backToSignIn")}
          </button>
        </div>
      </section>
      <p className="admin-auth-journey__brand" aria-hidden="true">SHOWROOM / OPERATIONS</p>
    </div>
  );
}

function AdminLoginScreen({ onLogin }) {
  const { t } = useTranslation("admin");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showPassword, setShowPassword] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    const credentials = new FormData(e.currentTarget);
    const username = String(credentials.get("username") ?? "").trim();
    const password = String(credentials.get("password") ?? "");
    if (!username || !password) return;
    setLoading(true);
    setError(null);
    try {
      const me = await loginAdmin(username, password);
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
      <div className="admin-login-layout">
        <section className="admin-login-context" aria-labelledby="admin-login-context-title">
          <div className="admin-login-context__art" aria-hidden="true" />
          <div className="admin-login-context__content">
            <div className="admin-login-context__identity">
              <span className="admin-login-context__logo" aria-hidden="true">SW</span>
              <span>{t("login.workspaceLabel")}</span>
            </div>
            <p className="admin-login-context__eyebrow">{t("login.contextEyebrow")}</p>
            <h1 id="admin-login-context-title">{t("login.contextTitle")}</h1>
            <p className="admin-login-context__description">{t("login.contextDescription")}</p>
            <ul className="admin-login-context__features">
              {["featureProducts", "featurePublishing", "featureAssets"].map((key) => (
                <li key={key}>
                  <Check aria-hidden="true" />
                  <span>{t(`login.${key}`)}</span>
                </li>
              ))}
            </ul>
            <p className="admin-login-context__restricted">
              <span aria-hidden="true" />
              {t("login.restrictedAccess")}
            </p>
          </div>
        </section>

        <section className="admin-login-form-panel" aria-labelledby="admin-login-title">
          <div className="admin-login-card admin-login-card--sign-in">
            <div className="admin-login-card__toolbar">
              <LanguageSwitcher />
            </div>
            <div className="admin-login-form-header">
              <h2 id="admin-login-title">{t("login.title")}</h2>
              <p>{t("login.tagline")}</p>
            </div>
            <form className="admin-login-form" onSubmit={handleSubmit} aria-busy={loading}>
              <label className="admin-login-field">
                <span>{t("login.username")}</span>
                <input
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoFocus
                  placeholder="admin"
                  required
                />
              </label>
              <label className="admin-login-field">
                <span>{t("login.password")}</span>
                <div className="admin-login-password-input">
                  <input
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    className="admin-login-password-toggle"
                    aria-label={t(showPassword ? "login.hidePassword" : "login.showPassword")}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((visible) => !visible)}
                  >
                    {showPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                  </button>
                </div>
              </label>
              {error && <p className="admin-error" role="alert">{error}</p>}
              <button
                type="submit"
                className="admin-login-submit"
                disabled={loading}
              >
                {loading ? t("login.signingIn") : t("login.signIn")}
              </button>
            </form>
            <p className="admin-login-access-note">{t("login.accessNote")}</p>
          </div>
        </section>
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
  if (pathname === "/admin/community") return { kind: "community" };
  if (pathname === "/admin/release-notes") return { kind: "release-notes" };
  if (pathname === "/admin/profile") return { kind: "profile" };
  if (pathname === "/admin/profile/security") return { kind: "security" };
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
  return (
    <div className="admin-route-loading">
      <ListLoadingState label={label ?? t("routeLoading.default")} />
    </div>
  );
}
