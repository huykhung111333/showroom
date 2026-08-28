import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  BrowserRouter,
  Link,
  NavLink,
  Navigate,
  Outlet,
  Routes,
  Route,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  Box,
  Check,
  ChevronLeft,
  Grid2X2,
  List,
  Search,
  MapPinned,
  MousePointerClick,
  Share2,
  X,
} from "lucide-react";
import { Badge } from "../components/ui/Badge";
import { LanguageSwitcher } from "../i18n/LanguageSwitcher.jsx";
import { useDocumentTitle } from "../metadata/documentTitle.js";
// Lazy-loaded so the landing/catalog routes don't pull the Three.js runtime
// (three-vendor, ~400 KB gzip) into the initial bundle — it loads only when a
// visitor actually opens a 3D product/showroom experience (T18).
const ProductViewerExperience = lazy(() =>
  import("../viewer/ProductViewerExperience").then((m) => ({ default: m.ProductViewerExperience })),
);
const QuickViewRecommendationPanel = lazy(() =>
  import("../viewer/ProductViewerExperience").then((m) => ({ default: m.QuickViewRecommendationPanel })),
);
const ShowroomV2Viewer = lazy(() =>
  import("../showroom-v2/viewer/ShowroomV2Viewer").then((m) => ({ default: m.ShowroomV2Viewer })),
);
import { Breadcrumbs } from "./components/Breadcrumbs";
import { PublicStatus } from "./components/PublicStatus";
import { ProductDetailPage } from "./ProductDetailPage";
import { ShowroomDetailPage } from "./ShowroomDetailPage";
import {
  buildCatalogApiQuery,
  CURSOR_CAPABLE_SORTS,
  MAX_CATALOG_PAGE,
  mergeCatalogItems,
  readCatalogState,
  updateCatalogParams,
} from "./catalogQuery";
import { fetchPublishedProductConfig, fetchPublishedProducts, fetchPublishedReleaseNotes, fetchPublishedShowrooms } from "./publicApi";
import { PUBLIC_DOCUMENT_TITLE_KEYS } from "./publicDocumentTitles.js";
import { selectLandingShowrooms, showroomEnterHref } from "./landingShowrooms.js";
import { useDocumentMeta } from "./useDocumentMeta.js";
import { ReleaseNotesDialog } from "../release-notes/ReleaseNotesDialog.jsx";
import { getUnseenReleaseNoteIds, markReleaseNotesSeen } from "../release-notes/releaseNoteVisibility.js";

export default function PublicWebsite() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<ChromeLayout />}>
          <Route index element={<IndexRoute />} />
          <Route path="products" element={<ProductsPage />} />
          <Route path="products/:id" element={<ProductDetailPage />} />
          <Route path="showrooms" element={<ShowroomsPage />} />
          <Route path="showrooms/:id" element={<ShowroomDetailPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        <Route path="products/:id/view" element={<ProductViewerRoute />} />
        <Route path="showroom/:id" element={<LegacyProductRedirect />} />
        <Route path="showrooms/:id/enter" element={<ShowroomViewerRoute />} />
      </Routes>
    </BrowserRouter>
  );
}

// Legacy `/?product=<id>` query form once documented in
// docs/PROJECT.md as rewriting to the product route, but never
// actually implemented — this is where that rewrite now lives.
function IndexRoute() {
  const [searchParams] = useSearchParams();
  const productId = searchParams.get("product");
  if (productId) {
    const rest = new URLSearchParams(searchParams);
    rest.delete("product");
    const query = rest.toString();
    return <Navigate replace to={`/products/${encodeURIComponent(productId)}${query ? `?${query}` : ""}`} />;
  }
  return <LandingPage />;
}

// `/showroom/:id` (singular) used to silently alias the product viewer
// without changing the URL bar. Now a real redirect to the canonical path,
// preserving any query string (color/material/environment/preview).
function LegacyProductRedirect() {
  const { id } = useParams();
  const location = useLocation();
  return <Navigate replace to={`/products/${encodeURIComponent(id)}${location.search}`} />;
}

function ChromeLayout() {
  const { t } = useTranslation("public");
  const location = useLocation();
  const variant = location.pathname === "/" ? "landing" : "content";
  return (
    <div className={`public-site public-site--${variant}`}>
      <PublicHeader />
      <main id="public-main">
        <Outlet />
      </main>
      <footer className="public-footer">{t("footer.tagline")}</footer>
    </div>
  );
}

// The two full-bleed 3D routes render without header/footer chrome and lock
// body scroll for the duration of the canvas, same as before. `backTo` links
// to the Detail page the visitor came from (not the Catalog), so "back"
// returns to where the CTA was clicked.
function ViewerShell({ backLabel, backTo, children }) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  return (
    <div className="public-site public-site--viewer">
      {backTo && (
        <Link className="public-viewer-back-link" to={backTo} aria-label={backLabel}>
          <ChevronLeft aria-hidden="true" />
          <span>{backLabel}</span>
        </Link>
      )}
      <main>{children}</main>
    </div>
  );
}

function ProductViewerRoute() {
  const { t } = useTranslation("public");
  const { id } = useParams();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const previewToken = searchParams.get("preview");
  const backTo = location.state?.backTo ?? `/products/${encodeURIComponent(id)}`;
  const backLabel = location.state?.backLabel ?? t("viewerGate.backToProduct");
  return (
    <ViewerShell backLabel={backLabel} backTo={backTo}>
      <PublicProductViewerPage key={`${id}-${previewToken ?? ""}`} productId={id} previewToken={previewToken} />
    </ViewerShell>
  );
}

function ShowroomViewerRoute() {
  const { t } = useTranslation("public");
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const previewToken = searchParams.get("preview");
  // No ViewerShell backTo/backLabel here: ShowroomV2Viewer already renders
  // its own top-bar back-link (unlike ProductViewerExperience, which has
  // none) - see its `.v2-back-link`, retargeted to the Detail page in T5.
  return (
    <ViewerShell>
      <LazyViewerBoundary fallback={<ViewerLoadError />}>
        <Suspense fallback={<ViewerStatus>{t("viewerGate.loadingShowroom")}</ViewerStatus>}>
          <ShowroomV2Viewer key={id} slugOrId={id} previewToken={previewToken} />
        </Suspense>
      </LazyViewerBoundary>
    </ViewerShell>
  );
}

function PublicHeader() {
  const { t } = useTranslation("public");
  return (
    <header className="public-header">
      <a className="public-skip-link" href="#public-main">{t("nav.skipToContent")}</a>
      <Link className="public-brand" to="/">
        SHOWROOM / 3D
      </Link>
      <nav aria-label={t("nav.mainNavigation")}>
        <NavLink end to="/">
          {t("nav.home")}
        </NavLink>
        <NavLink to="/products">
          {t("nav.products")}
        </NavLink>
        <NavLink to="/showrooms">
          {t("nav.showrooms")}
        </NavLink>
      </nav>
      <LanguageSwitcher />
    </header>
  );
}

function LandingPage() {
  const { t } = useTranslation("public");
  useDocumentMeta({
    title: t(`documentTitles.${PUBLIC_DOCUMENT_TITLE_KEYS.home}`),
    description: t("landing.heroDescription"),
    path: "/",
    brand: "",
  });
  const productsState = usePublishedProducts(3);
  const showroomsState = usePublishedShowroomsList(6);
  const navigate = useNavigate();
  const [heroQuery, setHeroQuery] = useState("");
  const landingShowrooms = selectLandingShowrooms(showroomsState.showrooms);
  const landingShowroomsState = { ...showroomsState, showrooms: landingShowrooms };
  const featuredShowroom = landingShowrooms[0];
  const featuredShowroomTo = showroomEnterHref(featuredShowroom);
  const releaseNotesState = usePublishedReleaseNotes(100);
  const [releaseNotesDismissed, setReleaseNotesDismissed] = useState(false);
  const navigate = useNavigate();
  const [heroQuery, setHeroQuery] = useState("");
  const landingShowrooms = selectLandingShowrooms(showroomsState.showrooms);
  const landingShowroomsState = { ...showroomsState, showrooms: landingShowrooms };
  const featuredShowroom = landingShowrooms[0];
  const featuredShowroomTo = showroomEnterHref(featuredShowroom);

  const releaseNotesOpen = !releaseNotesDismissed
    && !releaseNotesState.loading
    && getUnseenReleaseNoteIds(releaseNotesState.notes).length > 0;

  function handleHeroSearchSubmit(event) {
    event.preventDefault();
    const trimmed = heroQuery.trim();
    navigate(trimmed ? `/products?q=${encodeURIComponent(trimmed)}` : "/products");
  }

  return (
    <div className="public-landing">
      <ReleaseNotesDialog
        labels={{
          eyebrow: t("releaseNotes.eyebrow"),
          title: t("releaseNotes.title"),
          history: t("releaseNotes.history"),
          close: t("releaseNotes.close"),
          acknowledge: t("releaseNotes.acknowledge"),
        }}
        notes={releaseNotesState.notes}
        onClose={() => {
          markReleaseNotesSeen(releaseNotesState.notes.map((note) => note.id));
          setReleaseNotesDismissed(true);
        }}
        open={releaseNotesOpen}
      />
      <section className="public-landing-hero">
        <span className="public-landing-hero-index" aria-hidden="true">01 / 04</span>
        <div className="public-landing-hero-copy">
          <Badge className="public-landing-badge" variant="info">
            {t("landing.heroEyebrow")}
          </Badge>
          <h1><span>{t("landing.heroTitleLive")}</span></h1>
          <p>{t("landing.heroDescriptionLive")}</p>
          <form className="public-landing-hero-search" onSubmit={handleHeroSearchSubmit} role="search">
            <input
              id="public-landing-hero-search"
              name="q"
              aria-label={t("landing.searchAriaLabel")}
              autoComplete="off"
              onChange={(event) => setHeroQuery(event.target.value)}
              placeholder={t("landing.searchPlaceholder")}
              type="search"
              value={heroQuery}
            />
            <button type="submit">{t("landing.searchButton")}</button>
          </form>
          <div className="public-landing-actions">
            <Link className="public-landing-button public-landing-button--primary" to={featuredShowroomTo}>
              {featuredShowroom ? t("landing.ctaFeaturedShowroom") : t("landing.ctaExploreShowrooms")}
              <ArrowRight aria-hidden="true" />
            </Link>
            <Link className="public-landing-button public-landing-button--secondary" to="/products">
              {t("landing.ctaExploreProducts")}
              <ArrowRight aria-hidden="true" />
            </Link>
          </div>
          <div className="public-landing-status" aria-label={t("landing.platformCapabilities")}>
            <span><Check aria-hidden="true" /> {t("landing.capabilityBrowserBased")}</span>
            <span><Check aria-hidden="true" /> {t("landing.capabilityShareable")}</span>
            <span><Check aria-hidden="true" /> {t("landing.capabilityGuided")}</span>
          </div>
        </div>
        <FeaturedShowroom state={landingShowroomsState} />
      </section>

      <section className="public-landing-section public-landing-journey" aria-labelledby="landing-journey">
        <div className="public-landing-section-heading">
          <p>{t("landing.journeyKicker")}</p>
          <h2 id="landing-journey">{t("landing.journeyTitle")}</h2>
          <span>{t("landing.journeyDescription")}</span>
        </div>
        <ol className="public-landing-journey-list">
          <JourneyStep
            icon={Box}
            index="01"
            imageUrl="/images/landing/journey-materials-v1.webp"
            title={t("landing.journeyStep1Title")}
            description={t("landing.journeyStep1Description")}
          />
          <JourneyStep
            icon={MousePointerClick}
            index="02"
            imageUrl="/images/landing/journey-detail-v1.webp"
            title={t("landing.journeyStep2Title")}
            description={t("landing.journeyStep2Description")}
          />
          <JourneyStep
            icon={Share2}
            index="03"
            imageUrl="/images/landing/journey-space-v1.webp"
            title={t("landing.journeyStep3Title")}
            description={t("landing.journeyStep3Description")}
          />
        </ol>
      </section>

      <section className="public-landing-section public-landing-products" aria-labelledby="landing-products">
        <div className="public-landing-section-heading">
          <p>{t("landing.productsKicker")}</p>
          <h2 id="landing-products">{t("landing.productsTitle")}</h2>
          <span>{t("landing.productsDescription")}</span>
        </div>
        <ProductState state={productsState} limit={3} />
      </section>

      {landingShowrooms.length > 0 ? (
        <section className="public-landing-section public-landing-showrooms" aria-labelledby="landing-showrooms">
          <div className="public-landing-section-heading">
            <p>{t("landing.showroomsKicker")}</p>
            <h2 id="landing-showrooms">{t("landing.showroomsTitle")}</h2>
            <span>{t("landing.showroomsDescription")}</span>
          </div>
          <ShowroomPreviewState limit={3} state={landingShowroomsState} />
        </section>
      ) : null}

      <section className="public-landing-cta">
        <p>{t("landing.ctaKicker")}</p>
        <h2>{t("landing.ctaTitle")}</h2>
        <Link className="public-landing-button public-landing-button--primary" to="/showrooms">
          {t("landing.ctaButton")}
          <ArrowRight aria-hidden="true" />
        </Link>
      </section>
    </div>
  );
}

function FeaturedShowroom({ state }) {
  const { t } = useTranslation("public");

  if (state.loading) {
    return (
      <div className="public-landing-featured public-landing-featured--loading" aria-busy="true" aria-label={t("landing.featuredLoading")}>
        <span className="public-landing-featured__visual skeleton" />
        <div className="public-landing-featured__body">
          <span className="skeleton" />
          <span className="skeleton" />
          <span className="skeleton" />
        </div>
      </div>
    );
  }

  const showroom = state.showrooms[0];
  if (!showroom) {
    return (
      <aside className="public-landing-featured public-landing-featured--fallback">
        <span className="public-landing-featured__visual" aria-hidden="true">
          <img src="/images/landing/showroom-fallback-v1.webp" alt="" decoding="async" fetchPriority="high" loading="eager" />
        </span>
        <div className="public-landing-featured__body">
          <p className="public-landing-featured__eyebrow">{t("landing.featuredKicker")}</p>
          <h2>{t("landing.featuredFallbackTitle")}</h2>
          <p>{state.error ? t("landing.featuredError") : t("landing.featuredFallbackDescription")}</p>
          <Link className="public-landing-featured__action" to="/showrooms">
            {t("landing.ctaExploreShowrooms")} <ArrowRight aria-hidden="true" />
          </Link>
        </div>
      </aside>
    );
  }

  const enterTo = showroomEnterHref(showroom);
  const description = showroom.description ?? t("showrooms.fallbackDescription", { count: showroom.placementCount ?? 0 });

  return (
    <article className="public-landing-featured">
      <Link className="public-landing-featured__visual" to={enterTo} aria-label={t("landing.featuredAriaLabel", { name: showroom.name })}>
        <LandingHeroVisual url={showroom.thumbnailUrl} visual={showroom.visual} />
      </Link>
      <div className="public-landing-featured__body">
        <p className="public-landing-featured__eyebrow">{t("landing.featuredKicker")}</p>
        <h2>{showroom.name}</h2>
        <div className="public-landing-featured__meta">
          <span>{t(`showroom.spaceType.${showroom.spaceType}`, { defaultValue: showroom.spaceType })}</span>
          <span>{t("showrooms.placementsCount", { count: showroom.placementCount ?? 0 })}</span>
        </div>
        <p>{description}</p>
        <Link className="public-landing-featured__action" to={enterTo}>
          {t("landing.ctaEnterShowroom")} <ArrowRight aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

function LandingHeroVisual({ url, visual }) {
  const { t } = useTranslation("public");
  const [imageFailed, setImageFailed] = useState(false);

  if (!url || imageFailed) return <MapPinned aria-hidden="true" />;
  return (
    <>
      <img src={url} alt="" decoding="async" fetchPriority="high" loading="eager" onError={() => setImageFailed(true)} />
      {visual?.isAutoGenerated === true && visual.status === "READY" ? <span className="public-generated-visual-label">{t("visual.autoGenerated")}</span> : null}
    </>
  );
}

function JourneyStep({ description, icon: Icon, imageUrl, index, title }) {
  return (
    <li className="public-landing-journey-step">
      <span className="public-landing-journey-step__index" aria-hidden="true">{index}</span>
      <span className="public-landing-journey-step__icon"><Icon aria-hidden="true" /></span>
      <span className="public-landing-journey-step__visual" aria-hidden="true">
        <img src={imageUrl} alt="" decoding="async" loading="lazy" />
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
    </li>
  );
}

function ProductsPage() {
  const { t } = useTranslation("public");
  useDocumentMeta({
    title: t(`documentTitles.${PUBLIC_DOCUMENT_TITLE_KEYS.products}`),
    description: t("products.description"),
    path: "/products",
  });
  const [searchParams, setSearchParams] = useSearchParams();
  const catalogState = readCatalogState(searchParams);
  const catalog = useCatalogPages(fetchPublishedProducts, catalogState);
  const productsState = { ...catalog, products: catalog.items };
  const previewProductId = searchParams.get("preview");
  const previewProduct = productsState.products.find((product) => product.id === previewProductId) ?? null;

  function updateCatalog(changes, options) {
    setSearchParams((previous) => updateCatalogParams(previous, changes, options), { replace: true });
  }

  const handleClosePreview = useCallback(function handleClosePreview() {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete("preview");
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  const handleOpenPreviewRecommendation = useCallback(function handleOpenPreviewRecommendation(productId) {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set("preview", productId);
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  return (
    <section className="public-section public-page-intro public-products-page">
      <ProductsPageHeader />
      <ProductsSearchBar
        key={`search:${catalogState.q}`}
        onQueryChange={(value) => updateCatalog({ q: value })}
        onSortChange={(value) => updateCatalog({ sort: value })}
        onViewChange={(value) => updateCatalog({ view: value }, { resetPage: false })}
        query={catalogState.q}
        sort={catalogState.sort}
        view={catalogState.view}
      />
      <ProductState quickView state={productsState} total={productsState.total} view={catalogState.view} />
      {productsState.products.length < productsState.total && !productsState.loading && !productsState.error && (
        <CatalogPaginationFooter
          loading={productsState.loadingMore}
          onLoadMore={() => updateCatalog({ page: catalogState.page + 1 }, { resetPage: false })}
          page={catalogState.page}
          remaining={productsState.total - productsState.products.length}
        />
      )}
      {previewProductId && (
        <ProductQuickViewModal
          onClose={handleClosePreview}
          onOpenRecommendation={handleOpenPreviewRecommendation}
          product={previewProduct}
          productId={previewProductId}
          recommendations={productsState.products}
        />
      )}
    </section>
  );
}

function ProductsPageHeader() {
  const { t } = useTranslation("public");

  return (
    <div className="public-products-header">
      <Breadcrumbs items={[{ label: t("nav.home"), href: "/" }, { label: t("nav.products") }]} />
      <div className="public-products-header__bar">
        <div className="public-products-header__copy">
          <Badge className="public-content-badge" variant="info">{t("products.badge")}</Badge>
          <h1>{t("products.title")}</h1>
          <p>{t("products.description")}</p>
        </div>
      </div>
    </div>
  );
}

function ProductsSearchBar({ onQueryChange, onSortChange, onViewChange, query, sort, view }) {
  const { t } = useTranslation("public");
  const [draft, setDraft] = useState(query);
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (draft.trim() !== query) onQueryChange(draft.trim());
    }, 250);
    return () => window.clearTimeout(id);
  }, [draft, onQueryChange, query]);
  return (
    <section className="public-products-toolbar" aria-label={t("products.toolbarAriaLabel")}>
      <div className="public-products-toolbar__search">
        <span className="public-products-toolbar__label">{t("products.searchLabel")}</span>
        <label className="public-products-toolbar__input-wrap">
          <Search size={16} aria-hidden="true" />
          <input
            id="public-products-search"
            name="q"
            aria-label={t("products.searchAriaLabel")}
            autoComplete="off"
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t("products.searchPlaceholder")}
            type="search"
            value={draft}
          />
        </label>
      </div>
      <label className="public-catalog-control">
        <span>{t("products.sortLabel")}</span>
        <select aria-label={t("products.sortAriaLabel")} onChange={(event) => onSortChange(event.target.value)} value={sort}>
          <option value="newest">{t("products.sortNewest")}</option>
          <option value="name-asc">{t("products.sortNameAsc")}</option>
          <option value="name-desc">{t("products.sortNameDesc")}</option>
        </select>
      </label>
      <CatalogViewToggle onChange={onViewChange} value={view} />
    </section>
  );
}

function ShowroomsPage() {
  const { t } = useTranslation("public");
  useDocumentMeta({
    title: t(`documentTitles.${PUBLIC_DOCUMENT_TITLE_KEYS.showrooms}`),
    description: t("showrooms.description"),
    path: "/showrooms",
  });
  const [searchParams, setSearchParams] = useSearchParams();
  const catalogState = readCatalogState(searchParams, { showroom: true });
  const catalog = useCatalogPages(fetchPublishedShowrooms, catalogState);
  const state = { ...catalog, showrooms: catalog.items };

  const spaceTypeOptions = [
    { value: "", label: t("showroom.spaceType.all") },
    { value: "INFINITE_STUDIO", label: t("showroom.spaceType.INFINITE_STUDIO") },
    { value: "BOUNDED_ROOM", label: t("showroom.spaceType.BOUNDED_ROOM") },
    { value: "TEMPLATE", label: t("showroom.spaceType.TEMPLATE") },
  ];
  const sortOptions = [
    { value: "newest", label: t("showrooms.sortNewest") },
    { value: "name-asc", label: t("products.sortNameAsc") },
    { value: "name-desc", label: t("products.sortNameDesc") },
    { value: "placements-desc", label: t("showrooms.sortPlacements") },
  ];

  function updateParam(key, value) {
    setSearchParams((previous) => updateCatalogParams(previous, { [key]: value }), { replace: true });
  }
  const isFiltered = Boolean(catalogState.q || catalogState.type);

  return (
    <section className="public-section public-page-intro public-showrooms-page">
      <ShowroomsPageHeader />
      <ShowroomsToolbar
        key={catalogState.q}
        onQueryChange={(event) => updateParam("q", event.target.value)}
        onSortChange={(event) => updateParam("sort", event.target.value === "newest" ? "" : event.target.value)}
        onTypeChange={(event) => updateParam("type", event.target.value)}
        onViewChange={(value) => setSearchParams((previous) => updateCatalogParams(previous, { view: value }, { resetPage: false }), { replace: true })}
        query={catalogState.q}
        sort={catalogState.sort}
        sortOptions={sortOptions}
        spaceType={catalogState.type}
        spaceTypeOptions={spaceTypeOptions}
        view={catalogState.view}
      />
      {state.loading && <PublicStatus>{t("showrooms.loading")}</PublicStatus>}
      {state.error && <PublicStatus error>{t("showrooms.loadError")}</PublicStatus>}
      {!state.loading && !state.error && state.showrooms.length === 0 && (
        <PublicStatus>
          {isFiltered ? t("showrooms.emptyFiltered") : t("showrooms.emptyDefault")}
        </PublicStatus>
      )}
      {!state.loading && state.showrooms.length > 0 && (
        <ShowroomCatalogGrid
          showrooms={state.showrooms}
          totalCount={state.total}
          view={catalogState.view}
        />
      )}
      {state.showrooms.length < state.total && !state.loading && !state.error && (
        <CatalogPaginationFooter
          loading={state.loadingMore}
          onLoadMore={() => setSearchParams((previous) => updateCatalogParams(previous, { page: catalogState.page + 1 }, { resetPage: false }), { replace: true })}
          page={catalogState.page}
          remaining={state.total - state.showrooms.length}
        />
      )}
    </section>
  );
}

function ShowroomsPageHeader() {
  const { t } = useTranslation("public");

  return (
    <div className="public-showrooms-header">
      <Breadcrumbs items={[{ label: t("nav.home"), href: "/" }, { label: t("nav.showrooms") }]} />
      <div className="public-showrooms-header__bar">
        <div className="public-showrooms-header__copy">
          <Badge className="public-content-badge" variant="info">{t("showrooms.badge")}</Badge>
          <h1>{t("showrooms.title")}</h1>
          <p>{t("showrooms.description")}</p>
        </div>
      </div>
    </div>
  );
}

function ShowroomsToolbar({ onQueryChange, onSortChange, onTypeChange, onViewChange, query, sort, sortOptions, spaceType, spaceTypeOptions, view }) {
  const { t } = useTranslation("public");
  const [draft, setDraft] = useState(query);
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (draft.trim() !== query) onQueryChange({ target: { value: draft.trim() } });
    }, 250);
    return () => window.clearTimeout(id);
  }, [draft, onQueryChange, query]);

  return (
    <section className="public-showrooms-toolbar" aria-label={t("showrooms.toolbarAriaLabel")}>
      <div className="public-showrooms-toolbar__field public-showrooms-toolbar__field--search">
        <span className="public-showrooms-toolbar__label">{t("showrooms.searchLabel")}</span>
        <label className="public-showrooms-toolbar__input-wrap">
          <Search size={16} aria-hidden="true" />
          <input
            id="public-showrooms-search"
            name="q"
            aria-label={t("showrooms.searchAriaLabel")}
            autoComplete="off"
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t("showrooms.searchPlaceholder")}
            type="search"
            value={draft}
          />
        </label>
      </div>
      <label className="public-showrooms-toolbar__field public-showrooms-toolbar__field--type">
        <span className="public-showrooms-toolbar__label">{t("showrooms.filterLabel")}</span>
        <select aria-label={t("showrooms.filterAriaLabel")} onChange={onTypeChange} value={spaceType}>
          {spaceTypeOptions.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </label>
      <label className="public-showrooms-toolbar__field public-showrooms-toolbar__field--sort">
        <span className="public-showrooms-toolbar__label">{t("showrooms.sortLabel")}</span>
        <select aria-label={t("showrooms.sortAriaLabel")} onChange={onSortChange} value={sort}>
          {sortOptions.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </label>
      <CatalogViewToggle onChange={onViewChange} value={view} />
    </section>
  );
}

function ShowroomCatalogGrid({ showrooms, totalCount, view = "grid" }) {
  const { t } = useTranslation("public");
  return (
    <>
      <div className="public-showrooms-summary" aria-live="polite">
        <div>
          <span className="public-showrooms-summary__eyebrow">{t("showrooms.toolbarBrowse")}</span>
          <strong>{t("showrooms.resultsCount", { count: totalCount })}</strong>
        </div>
      </div>
      <div className={`public-showrooms-grid public-catalog-layout public-catalog-layout--${view}`}>
        {showrooms.map((showroom) => (
          <ShowroomCatalogCard key={showroom.id} showroom={showroom} />
        ))}
      </div>
    </>
  );
}

function ShowroomCatalogCard({ showroom }) {
  const { t } = useTranslation("public");
  const slugOrId = showroom.slug || showroom.id;
  const detailHref = `/showrooms/${encodeURIComponent(slugOrId)}`;
  const enterHref = `${detailHref}/enter`;

  return (
    <article className="public-showrooms-card">
      <Link className={`public-showrooms-card__media public-showrooms-card__media--${String(showroom.spaceType ?? "default").toLowerCase().replaceAll("_", "-")}`} to={detailHref} aria-label={showroom.name}>
        <PublicCardVisual url={showroom.thumbnailUrl} visual={showroom.visual} Fallback={MapPinned} />
      </Link>
      <div className="public-showrooms-card__body">
        <div className="public-showrooms-card__meta">
          <Badge className="public-content-badge" size="sm" variant="info">
            {t(`showroom.spaceType.${showroom.spaceType}`, { defaultValue: showroom.spaceType })}
          </Badge>
          <span>{t("showrooms.placementsCount", { count: showroom.placementCount ?? 0 })}</span>
        </div>
        <h2>
          <Link to={detailHref}>{showroom.name}</Link>
        </h2>
        <p>{showroom.description ?? t("showrooms.fallbackDescription")}</p>
        <div className="public-showrooms-card__actions">
          <Link className="public-showrooms-card__details" to={detailHref}>
            {t("showrooms.viewDetails")}
          </Link>
          <Link className="public-showrooms-card__enter" to={enterHref}>
            <span>{t("showrooms.enterShowroom")}</span>
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>
      </div>
    </article>
  );
}

function PublicProductViewerPage({ productId, previewToken }) {
  const { t } = useTranslation("public");
  const [state, setState] = useState({ product: null, loading: true, error: null });
  const pageTitle = state.loading
    ? t(`documentTitles.${PUBLIC_DOCUMENT_TITLE_KEYS.viewProduct}`)
    : state.error || !state.product
      ? t(`documentTitles.${PUBLIC_DOCUMENT_TITLE_KEYS.productNotFound}`)
      : t(`documentTitles.${PUBLIC_DOCUMENT_TITLE_KEYS.viewProductNamed}`, { name: state.product.name });
  useDocumentTitle({ pageTitle });

  useEffect(() => {
    const controller = new AbortController();
    fetchPublishedProductConfig(productId, previewToken, { signal: controller.signal })
      .then((product) => {
        setState({ product, loading: false, error: null });
      })
      .catch((error) => {
        if (error.name !== "AbortError") setState({ product: null, loading: false, error });
      });
    return () => controller.abort();
  }, [productId, previewToken]);

  if (state.loading) {
    return <ViewerStatus>{t("viewerGate.loadingProduct")}</ViewerStatus>;
  }

  if (state.error || !state.product) {
    return <ViewerStatus error>{t("viewerGate.productNotFound")}</ViewerStatus>;
  }

  return (
    <LazyViewerBoundary fallback={<ViewerLoadError />}>
      <Suspense fallback={<ViewerStatus>{t("viewerGate.loadingProduct")}</ViewerStatus>}>
        <ProductViewerExperience sourceConfig={state.product} />
      </Suspense>
    </LazyViewerBoundary>
  );
}

function ProductQuickViewModal({ onClose, onOpenRecommendation, product, productId, recommendations }) {
  const { t } = useTranslation("public");
  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);
  const previousFocusRef = useRef(null);
  const [configRetryNonce, setConfigRetryNonce] = useState(0);
  const [state, setState] = useState({ product: null, loading: true, error: null });
  const productName = state.product?.name ?? product?.name ?? productId;

  useEffect(() => {
    previousFocusRef.current = document.activeElement;
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    if (!dialog.open) dialog.showModal();
    closeButtonRef.current?.focus();

    function handleCancel(event) {
      event.preventDefault();
      onClose();
    }

    dialog.addEventListener("cancel", handleCancel);
    return () => {
      dialog.removeEventListener("cancel", handleCancel);
      if (dialog.open) dialog.close();
      previousFocusRef.current?.focus?.();
    };
  }, [onClose]);

  useEffect(() => {
    const controller = new AbortController();
    fetchPublishedProductConfig(productId, { signal: controller.signal })
      .then((productConfig) => {
        setState({ product: productConfig, loading: false, error: null });
      })
      .catch((error) => {
        if (error.name !== "AbortError") setState({ product: null, loading: false, error });
      });
    return () => controller.abort();
  }, [configRetryNonce, productId]);

  function retryConfig() {
    setState({ product: null, loading: true, error: null });
    setConfigRetryNonce((value) => value + 1);
  }

  function handleDialogClick(event) {
    if (event.target === event.currentTarget) onClose();
  }

  return (
    <dialog
      aria-label={t("quickView.ariaLabel", { name: productName })}
      className="public-product-quick-view"
      onClick={handleDialogClick}
      ref={dialogRef}
    >
      <div className="public-product-quick-view__shell">
        <header className="public-product-quick-view__header">
          <span className="public-product-quick-view__title">{productName}</span>
          <div className="public-product-quick-view__actions">
            <button
              aria-label={t("quickView.close")}
              className="public-product-quick-view__close"
              onClick={onClose}
              ref={closeButtonRef}
              type="button"
            >
              <X aria-hidden="true" />
            </button>
          </div>
        </header>
        <div className="public-product-quick-view__content">
          <div className="public-product-quick-view__body">
            <div className="public-product-quick-view__primary">
              <div className="public-product-quick-view__viewer-stage">
                {state.loading && !state.product && <QuickViewStatus>{t("quickView.loading")}</QuickViewStatus>}
                {state.error && !state.product && (
                  <QuickViewStatus error>
                    <span>{t("quickView.loadError")}</span>
                    <button type="button" onClick={retryConfig}>
                      {t("products.retry")}
                    </button>
                  </QuickViewStatus>
                )}
                {state.product && (
                  <LazyViewerBoundary fallback={<QuickViewLoadError />}>
                    <Suspense fallback={<QuickViewStatus>{t("viewerGate.loadingProduct")}</QuickViewStatus>}>
                      <ProductViewerExperience
                        mode="quick-view-full"
                        showRecommendations={false}
                        sourceConfig={state.product}
                      />
                    </Suspense>
                  </LazyViewerBoundary>
                )}
              </div>
              {state.product && <QuickViewDemoDetails product={state.product} />}
            </div>
            <Suspense fallback={null}>
              <QuickViewRecommendationPanel
                currentProductId={state.product?.id ?? productId}
                onOpen={onOpenRecommendation}
                products={recommendations}
              />
            </Suspense>
          </div>
        </div>
      </div>
    </dialog>
  );
}

function QuickViewStatus({ children, error = false }) {
  return (
    <div className={`public-product-quick-view__status${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>
      {children}
    </div>
  );
}

const QUICK_VIEW_LAYOUT_DEMO = {
  views: "12.4K",
  favorites: "318",
  polygons: "28.6K",
  format: "GLB / WebGL",
  published: "2026",
};

function QuickViewDemoDetails({ product }) {
  const { t } = useTranslation("public");
  const description = product.description || t("quickView.demo.fallbackDescription");
  const specs = [
    [t("quickView.demo.specPolygons"), QUICK_VIEW_LAYOUT_DEMO.polygons],
    [t("quickView.demo.specFormat"), QUICK_VIEW_LAYOUT_DEMO.format],
    [t("quickView.demo.specPublished"), QUICK_VIEW_LAYOUT_DEMO.published],
  ];

  return (
    <section className="public-product-quick-view__details" aria-label={t("quickView.demo.ariaLabel")}>
      <div className="public-product-quick-view__details-intro">
        <span>{t("quickView.demo.kicker")}</span>
        <h2>{product.name}</h2>
        <p>{description}</p>
      </div>
      <div className="public-product-quick-view__details-metrics" aria-label={t("quickView.demo.metricsAriaLabel")}>
        <span><strong>{QUICK_VIEW_LAYOUT_DEMO.views}</strong>{t("quickView.demo.views")}</span>
        <span><strong>{QUICK_VIEW_LAYOUT_DEMO.favorites}</strong>{t("quickView.demo.favorites")}</span>
      </div>
      <section className="public-product-quick-view__details-section">
        <h3>{t("quickView.demo.aboutHeading")}</h3>
        <p>{t("quickView.demo.aboutBody")}</p>
      </section>
      <dl className="public-product-quick-view__details-specs">
        {specs.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <section className="public-product-quick-view__details-section">
        <h3>{t("quickView.demo.commentsHeading")}</h3>
        <p>{t("quickView.demo.commentsBody")}</p>
      </section>
    </section>
  );
}

function ViewerStatus({ children, error = false }) {
  return (
    <section className="public-product-viewer public-product-viewer--status">
      <PublicStatus error={error}>{children}</PublicStatus>
    </section>
  );
}

// Suspense only handles the LOADING state of a lazily-imported viewer (T18). If
// the dynamic import itself REJECTS — a stale-deploy chunk 404, a cache miss, an
// offline blip — the subtree throws and, without a boundary, takes down the
// page. React.lazy caches a rejected import, so an in-place "retry" can't
// re-fetch; a full reload pulls fresh HTML + asset manifest and recovers.
function ViewerLoadError() {
  const { t } = useTranslation("public");
  return (
    <ViewerStatus error>
      <span>{t("viewerGate.loadFailed")}</span>{" "}
      <button type="button" className="public-status__retry" onClick={() => window.location.reload()}>
        {t("viewerGate.retry")}
      </button>
    </ViewerStatus>
  );
}

function QuickViewLoadError() {
  const { t } = useTranslation("public");
  return (
    <QuickViewStatus error>
      <span>{t("viewerGate.loadFailed")}</span>
      <button type="button" onClick={() => window.location.reload()}>{t("viewerGate.retry")}</button>
    </QuickViewStatus>
  );
}

class LazyViewerBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

function ProductGridSkeleton() {
  const { t } = useTranslation("public");
  return (
    <div className="public-products-grid" aria-busy="true" aria-label={t("products.loadingSkeletonAriaLabel")}>
      {Array.from({ length: 3 }).map((_, i) => (
        <article key={i} className="public-products-card public-catalog-card" aria-hidden="true">
          <div className="public-products-card__link">
            <span className="public-products-card__media skeleton" />
            <div className="public-products-card__body">
              <span className="skeleton" style={{ width: "48%", height: "1rem" }} />
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

function ProductState({ limit, quickView = false, state, total, view = "grid" }) {
  if (state.loading) {
    return <ProductGridSkeleton />;
  }

  if (state.error) {
    return <ProductsLoadError onRetry={state.retry} />;
  }

  const products = limit ? state.products.slice(0, limit) : state.products;
  if (products.length === 0) {
    return <ProductsEmptyState query={state.query} />;
  }

  return <ProductGrid products={products} quickView={quickView} total={total ?? products.length} view={view} />;
}

function ProductsLoadError({ onRetry }) {
  const { t } = useTranslation("public");
  return (
    <PublicStatus error>
      <div className="public-status__content">
        <span>{t("products.loadError")}</span>
        <button className="public-status__action" onClick={onRetry} type="button">
          {t("products.retry")}
        </button>
      </div>
    </PublicStatus>
  );
}

function ProductsEmptyState({ query }) {
  const { t } = useTranslation("public");
  return <PublicStatus>{query ? t("products.emptyFiltered") : t("products.emptyDefault")}</PublicStatus>;
}

function ProductGrid({ products, quickView = false, total = products.length, view = "grid" }) {
  const { t } = useTranslation("public");
  const [searchParams] = useSearchParams();

  return (
    <>
      <div className="public-products-summary" aria-live="polite">
        <div>
          <span className="public-products-summary__eyebrow">{t("landing.productsSummaryLabel")}</span>
          <strong>{t("landing.productsSummaryCount", { count: total })}</strong>
        </div>
      </div>
      <div className={`public-products-grid public-catalog-layout public-catalog-layout--${view}`}>
      {products.map((product) => (
        <ProductCard key={product.id} product={product} quickView={quickView} searchParams={searchParams} />
      ))}
      </div>
    </>
  );
}

function ProductCard({ product, quickView = false, searchParams }) {
  const { t } = useTranslation("public");
  const detailTo = `/products/${encodeURIComponent(product.id)}`;
  const primaryTo = quickView ? getProductQuickViewUrl(product.id, searchParams) : detailTo;

  return (
    <article className="public-products-card public-catalog-card">
      <Link
        className="public-products-card__link"
        to={primaryTo}
      >
        <span className="public-products-card__media" aria-hidden="true">
          <PublicCardVisual url={product.thumbnailUrl} visual={product.visual} Fallback={Box} />
        </span>
        <div className="public-products-card__body">
          <h2>{product.name}</h2>
          <p>{product.description}</p>
        </div>
      </Link>
      {/* Separate from the primary link (which opens Quick View) so this
          always navigates to the full detail page - two nested <a> elements
          aren't valid HTML, so it has to be a sibling, not nested inside. */}
      <Link className="public-products-card__detail-link" to={detailTo}>
        {t("landing.productDetailCta")} <ArrowRight aria-hidden="true" />
      </Link>
    </article>
  );
}

function PublicCardVisual({ url, visual, Fallback }) {
  const { t } = useTranslation("public");
  const [imageFailed, setImageFailed] = useState(false);
  if (!url || imageFailed) return <Fallback aria-hidden="true" />;
  return (
    <>
      <img src={url} alt="" loading="lazy" onError={() => setImageFailed(true)} />
      {visual?.isAutoGenerated === true && visual.status === "READY" ? <span className="public-generated-visual-label">{t("visual.autoGenerated")}</span> : null}
    </>
  );
}

function getProductQuickViewUrl(productId, searchParams) {
  const next = new URLSearchParams(searchParams);
  next.set("preview", productId);
  return `/products?${next.toString()}`;
}

function NotFoundPage() {
  const { t } = useTranslation("public");
  useDocumentTitle({
    pageTitle: t(`documentTitles.${PUBLIC_DOCUMENT_TITLE_KEYS.pageNotFound}`),
  });
  return (
    <section className="public-section public-not-found">
      <span className="public-not-found__code" aria-hidden="true">404</span>
      <h1>{t("notFound.message")}</h1>
      <Link to="/">{t("notFound.returnHome")} <ArrowRight aria-hidden="true" /></Link>
    </section>
  );
}

function CatalogViewToggle({ onChange, value }) {
  const { t } = useTranslation("public");
  return (
    <div className="public-catalog-view-toggle" role="group" aria-label={t("catalog.viewLabel")}>
      <button aria-pressed={value === "grid"} onClick={() => onChange("grid")} type="button"><Grid2X2 aria-hidden="true" /><span>{t("catalog.grid")}</span></button>
      <button aria-pressed={value === "list"} onClick={() => onChange("list")} type="button"><List aria-hidden="true" /><span>{t("catalog.list")}</span></button>
    </div>
  );
}

// Below the page cap: a "Load N more" button. At the cap: the safety valve
// (Task 2) that bounds the cold-load reconstruction path in useCatalogPages
// has been reached, so the button is replaced by an explanatory message
// instead of staying visible but permanently inert.
function CatalogPaginationFooter({ loading, onLoadMore, page, remaining }) {
  const { t } = useTranslation("public");
  if (page >= MAX_CATALOG_PAGE) {
    return <PublicStatus>{t("catalog.refineSearch")}</PublicStatus>;
  }
  return <CatalogLoadMore loading={loading} onClick={onLoadMore} remaining={remaining} />;
}

function CatalogLoadMore({ loading = false, onClick, remaining }) {
  const { t } = useTranslation("public");
  return (
    <div className="public-catalog-load-more">
      <button disabled={loading} onClick={onClick} type="button">
        {loading ? t("catalog.loadingMore") : t("catalog.loadMore", { count: remaining })}
      </button>
    </div>
  );
}

function usePublishedReleaseNotes(limit = 100) {
  const [state, setState] = useState({ notes: [], loading: true });

  useEffect(() => {
    const controller = new AbortController();
    fetchPublishedReleaseNotes({ signal: controller.signal, query: new URLSearchParams({ limit: String(limit), offset: "0" }) })
      .then((catalog) => setState({ notes: catalog.data, loading: false }))
      .catch((error) => {
        if (error.name !== "AbortError") setState({ notes: [], loading: false });
      });
    return () => controller.abort();
  }, [limit]);

  return state;
}

function usePublishedProducts(limit = 12) {
  const [state, setState] = useState({ products: [], loading: true, error: null });
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchPublishedProducts({ signal: controller.signal, query: new URLSearchParams({ limit: String(limit), offset: "0" }) })
      .then((catalog) => setState({ products: catalog.data, total: catalog.total, loading: false, error: null }))
      .catch((error) => {
        if (error.name !== "AbortError") {
          setState({ products: [], loading: false, error });
        }
      });
    return () => controller.abort();
  }, [limit, retryNonce]);

  function retry() {
    setState((current) => ({ ...current, loading: true, error: null }));
    setRetryNonce((value) => value + 1);
  }

  return { ...state, retry };
}

// Reconstructs the full accumulated list on cold load / filter change / an
// arbitrary page jump (e.g. a shared `?page=3` URL, or browser back/forward),
// but only fetches the single new batch when `page` grows by exactly 1 from
// an already-loaded state with the same filters - the common "Load more"
// click path. Avoids re-fetching every earlier batch on each click.
//
// Pagination is cursor-based (keyset) for sorts the API supports it for
// (CURSOR_CAPABLE_SORTS) - each batch's request carries forward the
// `nextCursor` from the previous batch's response, so a reconstruction walk
// (cold load / page-jump) must fetch batches sequentially rather than in
// parallel: batch N's cursor isn't known until batch N-1's response arrives.
// A sort with no keyset support (`placements-desc`) falls back to the
// previous offset-index math instead.
//
// `loading`/`loadingMore` are derived at render time from how `state`
// (loadedPage/filterKey/error) compares to the currently-requested
// page/filterKey, rather than stored and set synchronously inside the
// effect - an effect's job is to report the fetch's outcome via setState,
// not to flip a "now loading" flag itself.
function useCatalogPages(fetcher, catalogState) {
  const [state, setState] = useState({ items: [], total: 0, error: null, loadedPage: 0, filterKey: null, cursors: [] });
  const [retryNonce, setRetryNonce] = useState(0);
  const { page, q, sort, type = "" } = catalogState;
  const filterKey = `${q}|${sort}|${type}`;
  const useCursor = CURSOR_CAPABLE_SORTS.has(sort);

  const hasLoadedCurrent = state.filterKey === filterKey && state.loadedPage === page;
  const isIncrementalNextPage = state.filterKey === filterKey && page === state.loadedPage + 1;
  const loading = !state.error && !hasLoadedCurrent && !isIncrementalNextPage;
  const loadingMore = !state.error && !hasLoadedCurrent && isIncrementalNextPage;

  useEffect(() => {
    if (state.filterKey === filterKey && state.loadedPage === page) return undefined;

    const controller = new AbortController();
    const filters = { q, sort, type };

    function fetchBatch(batchIndex, cursor) {
      const mode = useCursor && cursor ? { cursor } : { offsetIndex: batchIndex };
      return fetcher({ signal: controller.signal, query: buildCatalogApiQuery(filters, mode) });
    }

    if (state.filterKey === filterKey && page === state.loadedPage + 1) {
      fetchBatch(state.loadedPage, state.cursors.at(-1))
        .then((result) => setState((current) => ({
          items: mergeCatalogItems(current.items, result.data),
          total: result.total,
          error: null,
          loadedPage: page,
          filterKey,
          cursors: [...current.cursors, result.nextCursor ?? null],
        })))
        .catch((error) => {
          if (error.name !== "AbortError") setState((current) => ({ ...current, error }));
        });
    } else {
      (async () => {
        let cursor = null;
        let items = [];
        let total = 0;
        const cursors = [];
        for (let batchIndex = 0; batchIndex < page; batchIndex += 1) {
          // each batch's cursor comes from the previous batch's response, so this can't be parallelized
          const result = await fetchBatch(batchIndex, cursor);
          items = mergeCatalogItems(items, result.data);
          total = result.total;
          cursor = result.nextCursor ?? null;
          cursors.push(cursor);
        }
        return { items, total, cursors };
      })()
        .then(({ items, total, cursors }) => setState({ items, total, error: null, loadedPage: page, filterKey, cursors }))
        .catch((error) => {
          if (error.name !== "AbortError") {
            setState({ items: [], total: 0, error, loadedPage: 0, filterKey, cursors: [] });
          }
        });
    }

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- q/sort/type folded into filterKey (the authoritative dep); `state` is read via closure intentionally, so a fetch's own setState doesn't retrigger this effect
  }, [fetcher, page, filterKey, retryNonce]);

  return {
    items: state.items,
    total: state.total,
    loading,
    loadingMore,
    error: state.error,
    query: q,
    retry() {
      setState((current) => ({ ...current, error: null }));
      setRetryNonce((value) => value + 1);
    },
  };
}

function usePublishedShowroomsList(limit = 12) {
  const [state, setState] = useState({ showrooms: [], loading: true, error: null });
  const [refreshNonce, setRefreshNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchPublishedShowrooms({ signal: controller.signal, query: new URLSearchParams({ limit: String(limit), offset: "0" }) })
      .then((catalog) => setState({ showrooms: catalog.data, total: catalog.total, loading: false, error: null }))
      .catch((error) => {
        if (error.name !== "AbortError") setState({ showrooms: [], loading: false, error });
      });
    return () => controller.abort();
  }, [limit, refreshNonce]);

  useEffect(() => {
    function refresh() {
      setRefreshNonce((value) => value + 1);
    }
    function refreshWhenVisible() {
      if (document.visibilityState === "visible") refresh();
    }
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, []);

  return state;
}

function ShowroomPreviewState({ limit, state }) {
  const { t } = useTranslation("public");

  if (state.loading) {
    return <ProductGridSkeleton />;
  }

  if (state.error) {
    return <PublicStatus error>{t("showrooms.previewLoadError")}</PublicStatus>;
  }

  const showrooms = limit ? state.showrooms.slice(0, limit) : state.showrooms;
  if (showrooms.length === 0) {
    return <PublicStatus>{t("showrooms.emptyDefault")}</PublicStatus>;
  }

  return (
    <div className="public-catalog-list">
      {showrooms.map((showroom) => (
        <article className="public-catalog-card" key={showroom.id}>
          <Link className="public-catalog-link" to={showroomEnterHref(showroom)}>
            <span className="public-catalog-thumb public-catalog-thumb--showroom" aria-hidden="true">
              <PublicCardVisual url={showroom.thumbnailUrl} visual={showroom.visual} Fallback={MapPinned} />
            </span>
            <div className="public-catalog-main">
              <div className="public-catalog-meta">
                <Badge className="public-content-badge" size="sm" variant="info">{t("landing.showroomStatus")}</Badge>
                <span>{t("landing.showroomPlacements", { count: showroom.placementCount ?? 0 })}</span>
              </div>
              <h2>{showroom.name}</h2>
              <p>{showroom.description ?? t("landing.showroomFallbackDescription")}</p>
            </div>
            <span className="public-catalog-action">{t("landing.ctaEnterShowroom")} <ArrowRight aria-hidden="true" /></span>
          </Link>
        </article>
      ))}
    </div>
  );
}
