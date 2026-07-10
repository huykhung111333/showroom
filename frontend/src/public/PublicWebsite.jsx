import { useEffect, useState } from "react";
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
  Search,
  MapPinned,
  MousePointerClick,
  Share2,
} from "lucide-react";
import { Badge } from "../components/ui/Badge";
import { LanguageSwitcher } from "../i18n/LanguageSwitcher.jsx";
import { ProductViewerExperience } from "../viewer/ProductViewerExperience";
import { ShowroomV2Viewer } from "../showroom-v2/viewer/ShowroomV2Viewer";
import { Breadcrumbs } from "./components/Breadcrumbs";
import { PublicStatus } from "./components/PublicStatus";
import { ProductDetailPage } from "./ProductDetailPage";
import { ShowroomDetailPage } from "./ShowroomDetailPage";
import { matchesProductQuery, matchesShowroomQuery, matchesSpaceType } from "./catalogFilters";
import { fetchPublishedProductConfig, fetchPublishedProducts, fetchPublishedShowrooms } from "./publicApi";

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
// docs/02_ARCHITECTURE.md as rewriting to the product route, but never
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
      <main>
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
  const [searchParams] = useSearchParams();
  const previewToken = searchParams.get("preview");
  return (
    <ViewerShell backLabel={t("viewerGate.backToProduct")} backTo={`/products/${encodeURIComponent(id)}`}>
      <PublicProductViewerPage key={`${id}-${previewToken ?? ""}`} productId={id} previewToken={previewToken} />
    </ViewerShell>
  );
}

function ShowroomViewerRoute() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const previewToken = searchParams.get("preview");
  // No ViewerShell backTo/backLabel here: ShowroomV2Viewer already renders
  // its own top-bar back-link (unlike ProductViewerExperience, which has
  // none) - see its `.v2-back-link`, retargeted to the Detail page in T5.
  return (
    <ViewerShell>
      <ShowroomV2Viewer key={id} slugOrId={id} previewToken={previewToken} />
    </ViewerShell>
  );
}

function PublicHeader() {
  const { t } = useTranslation("public");
  return (
    <header className="public-header">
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
  const productsState = usePublishedProducts();
  const showroomsState = usePublishedShowroomsList();
  const navigate = useNavigate();
  const [heroQuery, setHeroQuery] = useState("");

  function handleHeroSearchSubmit(event) {
    event.preventDefault();
    const trimmed = heroQuery.trim();
    navigate(trimmed ? `/products?q=${encodeURIComponent(trimmed)}` : "/products");
  }

  return (
    <div className="public-landing">
      <section className="public-landing-hero">
        <div className="public-landing-hero-copy">
          <Badge className="public-landing-badge" variant="info">
            {t("landing.badge")}
          </Badge>
          <h1>{t("landing.heroTitle")}</h1>
          <p>{t("landing.heroDescription")}</p>
          <form className="public-landing-hero-search" onSubmit={handleHeroSearchSubmit} role="search">
            <input
              aria-label={t("landing.searchAriaLabel")}
              onChange={(event) => setHeroQuery(event.target.value)}
              placeholder={t("landing.searchPlaceholder")}
              type="search"
              value={heroQuery}
            />
            <button type="submit">{t("landing.searchButton")}</button>
          </form>
          <div className="public-landing-actions">
            <Link className="public-landing-button public-landing-button--primary" to="/products">
              {t("landing.ctaExploreProducts")}
              <ArrowRight aria-hidden="true" />
            </Link>
            <Link className="public-landing-button public-landing-button--secondary" to="/showrooms">
              {t("landing.ctaExploreShowrooms")}
              <ArrowRight aria-hidden="true" />
            </Link>
          </div>
          <div className="public-landing-status" aria-label={t("landing.platformCapabilities")}>
            <span><Check aria-hidden="true" /> {t("landing.capabilityBrowserBased")}</span>
            <span><Check aria-hidden="true" /> {t("landing.capabilityShareable")}</span>
            <span><Check aria-hidden="true" /> {t("landing.capabilityGuided")}</span>
          </div>
        </div>
        <ProductsPreview productsState={productsState} />
      </section>

      <section className="public-landing-section" aria-labelledby="landing-features">
        <div className="public-landing-section-heading">
          <p>{t("landing.featuresKicker")}</p>
          <h2 id="landing-features">{t("landing.featuresTitle")}</h2>
          <span>{t("landing.featuresDescription")}</span>
        </div>
        <div className="public-landing-feature-grid">
          <FeatureCard
            icon={Box}
            title={t("landing.feature1Title")}
            description={t("landing.feature1Description")}
          />
          <FeatureCard
            icon={MapPinned}
            title={t("landing.feature2Title")}
            description={t("landing.feature2Description")}
          />
          <FeatureCard
            icon={MousePointerClick}
            title={t("landing.feature3Title")}
            description={t("landing.feature3Description")}
          />
          <FeatureCard
            icon={Share2}
            title={t("landing.feature4Title")}
            description={t("landing.feature4Description")}
          />
        </div>
      </section>

      <section className="public-landing-section public-landing-value">
        <div>
          <p className="public-landing-kicker">{t("landing.valueKicker")}</p>
          <h2>{t("landing.valueTitle")}</h2>
        </div>
        <ul>
          <li><Check aria-hidden="true" /> {t("landing.valueItem1")}</li>
          <li><Check aria-hidden="true" /> {t("landing.valueItem2")}</li>
          <li><Check aria-hidden="true" /> {t("landing.valueItem3")}</li>
        </ul>
      </section>

      <section className="public-landing-section" aria-labelledby="landing-products">
        <div className="public-landing-section-heading">
          <p>{t("landing.productsKicker")}</p>
          <h2 id="landing-products">{t("landing.productsTitle")}</h2>
          <span>{t("landing.productsDescription")}</span>
        </div>
        <ProductState state={productsState} limit={3} />
      </section>

      <section className="public-landing-section" aria-labelledby="landing-showrooms">
        <div className="public-landing-section-heading">
          <p>{t("landing.showroomsKicker")}</p>
          <h2 id="landing-showrooms">{t("landing.showroomsTitle")}</h2>
          <span>{t("landing.showroomsDescription")}</span>
        </div>
        <ShowroomPreviewState limit={3} state={showroomsState} />
      </section>

      <section className="public-landing-cta">
        <p>{t("landing.ctaKicker")}</p>
        <h2>{t("landing.ctaTitle")}</h2>
        <Link className="public-landing-button public-landing-button--primary" to="/products">
          {t("landing.ctaButton")}
          <ArrowRight aria-hidden="true" />
        </Link>
      </section>
    </div>
  );
}

function ProductsPreview({ productsState }) {
  const { t } = useTranslation("public");
  const featuredProducts = productsState.products.slice(0, 3);

  return (
    <div className="public-landing-preview" aria-label={t("landing.previewLabel")}>
      <div className="public-landing-preview-bar">
        <span>{t("landing.previewHeading")}</span>
        <span className="public-landing-preview-status">{t("landing.previewLive")}</span>
      </div>
      <div className="public-landing-preview-stage" aria-hidden="true">
        <div className="public-landing-preview-orbit" />
        <div className="public-landing-preview-object">
          <Box />
        </div>
        <span className="public-landing-preview-hotspot public-landing-preview-hotspot--one" />
        <span className="public-landing-preview-hotspot public-landing-preview-hotspot--two" />
      </div>
      <div className="public-landing-preview-products">
        {productsState.loading && <span>{t("landing.previewLoading")}</span>}
        {productsState.error && <span>{t("landing.previewError")}</span>}
        {!productsState.loading && !productsState.error && featuredProducts.length === 0 && (
          <span>{t("products.emptyDefault")}</span>
        )}
        {featuredProducts.map((product) => (
          <Link className="public-landing-product-card" key={product.id} to={`/products/${encodeURIComponent(product.id)}`}>
            <span>
              <strong>{product.name}</strong>
              <small>{t("products.viewProduct")}</small>
            </span>
            <ArrowRight aria-hidden="true" />
          </Link>
        ))}
      </div>
    </div>
  );
}

function FeatureCard({ description, icon: Icon, title }) {
  return (
    <article className="public-landing-feature-card">
      <span className="public-landing-feature-icon"><Icon aria-hidden="true" /></span>
      <h3>{title}</h3>
      <p>{description}</p>
    </article>
  );
}

function ProductsPage() {
  const productsState = usePublishedProducts();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get("q") ?? "";

  function handleQueryChange(event) {
    const value = event.target.value;
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set("q", value);
        else next.delete("q");
        return next;
      },
      { replace: true },
    );
  }

  return (
    <section className="public-section public-page-intro public-products-page">
      <ProductsPageHeader />
      <ProductsSearchBar onQueryChange={handleQueryChange} query={query} />
      <ProductState query={query} state={productsState} />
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

function ProductsSearchBar({ onQueryChange, query }) {
  const { t } = useTranslation("public");
  return (
    <section className="public-products-toolbar" aria-label={t("products.toolbarAriaLabel")}>
      <div className="public-products-toolbar__search">
        <span className="public-products-toolbar__label">{t("products.searchLabel")}</span>
        <label className="public-products-toolbar__input-wrap">
          <Search size={16} aria-hidden="true" />
          <input
            aria-label={t("products.searchAriaLabel")}
            onChange={onQueryChange}
            placeholder={t("products.searchPlaceholder")}
            type="search"
            value={query}
          />
        </label>
      </div>
    </section>
  );
}

function ShowroomsPage() {
  const { t } = useTranslation("public");
  const state = usePublishedShowroomsList();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get("q") ?? "";
  const spaceType = searchParams.get("type") ?? "";

  const spaceTypeOptions = [
    { value: "", label: t("showroom.spaceType.all") },
    { value: "INFINITE_STUDIO", label: t("showroom.spaceType.INFINITE_STUDIO") },
    { value: "BOUNDED_ROOM", label: t("showroom.spaceType.BOUNDED_ROOM") },
    { value: "TEMPLATE", label: t("showroom.spaceType.TEMPLATE") },
  ];

  function updateParam(key, value) {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  }

  const filteredShowrooms = state.showrooms.filter(
    (showroom) => matchesShowroomQuery(showroom, query) && matchesSpaceType(showroom, spaceType),
  );
  const isFiltered = Boolean(query || spaceType);

  return (
    <section className="public-section public-page-intro">
      <Breadcrumbs items={[{ label: t("nav.home"), href: "/" }, { label: t("nav.showrooms") }]} />
      <div className="public-section-heading">
        <Badge className="public-content-badge" variant="info">{t("showrooms.badge")}</Badge>
        <h1>{t("showrooms.title")}</h1>
        <p>{t("showrooms.description")}</p>
      </div>
      <div className="public-catalog-search">
        <input
          aria-label={t("showrooms.searchAriaLabel")}
          onChange={(event) => updateParam("q", event.target.value)}
          placeholder={t("showrooms.searchPlaceholder")}
          type="search"
          value={query}
        />
        <select aria-label={t("showrooms.filterAriaLabel")} onChange={(event) => updateParam("type", event.target.value)} value={spaceType}>
          {spaceTypeOptions.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </div>
      {state.loading && <PublicStatus>{t("showrooms.loading")}</PublicStatus>}
      {state.error && <PublicStatus error>{t("showrooms.loadError")}</PublicStatus>}
      {!state.loading && !state.error && filteredShowrooms.length === 0 && (
        <PublicStatus>
          {isFiltered ? t("showrooms.emptyFiltered") : t("showrooms.emptyDefault")}
        </PublicStatus>
      )}
      {!state.loading && filteredShowrooms.length > 0 && (
        <div className="public-catalog-list">
          {filteredShowrooms.map((showroom) => (
            <article className="public-catalog-card" key={showroom.id}>
              <Link className="public-catalog-link" to={`/showrooms/${encodeURIComponent(showroom.slug || showroom.id)}`}>
                <span className="public-catalog-thumb" aria-hidden="true"><Box /></span>
                <div className="public-catalog-main">
                  <div className="public-catalog-meta">
                    <Badge className="public-content-badge" size="sm" variant="info">{t("status.PUBLISHED", { ns: "common" })}</Badge>
                    <span>{t("showrooms.placementsCount", { count: showroom.placements?.length ?? 0 })}</span>
                  </div>
                  <h2>{showroom.name}</h2>
                  <p>{showroom.description ?? t("showrooms.fallbackDescription")}</p>
                </div>
                <span className="public-catalog-action">{t("showrooms.enterShowroom")} <ArrowRight aria-hidden="true" /></span>
              </Link>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function PublicProductViewerPage({ productId, previewToken }) {
  const { t } = useTranslation("public");
  const [state, setState] = useState({ product: null, loading: true, error: null });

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

  return <ProductViewerExperience sourceConfig={state.product} />;
}

function ViewerStatus({ children, error = false }) {
  return (
    <section className="public-product-viewer public-product-viewer--status">
      <PublicStatus error={error}>{children}</PublicStatus>
    </section>
  );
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

function ProductState({ limit, query, state }) {
  if (state.loading) {
    return <ProductGridSkeleton />;
  }

  if (state.error) {
    return <ProductsLoadError onRetry={state.retry} />;
  }

  const products = getVisibleProducts(state.products, { limit, query });
  if (products.length === 0) {
    return <ProductsEmptyState query={query} />;
  }

  return <ProductGrid products={products} />;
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

function ProductGrid({ products }) {
  const { t } = useTranslation("public");

  return (
    <>
      <div className="public-products-summary" aria-live="polite">
        <div>
          <span className="public-products-summary__eyebrow">{t("products.toolbarBrowse")}</span>
          <strong>{t("products.resultsCount", { count: products.length })}</strong>
        </div>
      </div>
      <div className="public-products-grid">
      {products.map((product) => (
        <ProductCard key={product.id} product={product} />
      ))}
      </div>
    </>
  );
}

function ProductCard({ product }) {
  return (
    <article className="public-products-card public-catalog-card">
      <Link
        className="public-products-card__link"
        to={`/products/${encodeURIComponent(product.id)}`}
      >
        <span className="public-products-card__media" aria-hidden="true">
          {product.thumbnailUrl ? (
            <img src={product.thumbnailUrl} alt="" loading="lazy" />
          ) : (
            <Box />
          )}
        </span>
        <div className="public-products-card__body">
          <h2>{product.name}</h2>
        </div>
      </Link>
    </article>
  );
}

function getVisibleProducts(products, { limit, query }) {
  const filtered = query ? products.filter((product) => matchesProductQuery(product, query)) : products;
  return limit ? filtered.slice(0, limit) : filtered;
}

function NotFoundPage() {
  const { t } = useTranslation("public");
  return (
    <PublicStatus error>
      {t("notFound.message")} <Link to="/">{t("notFound.returnHome")}</Link>
    </PublicStatus>
  );
}

function usePublishedProducts() {
  const [state, setState] = useState({ products: [], loading: true, error: null });
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchPublishedProducts({ signal: controller.signal })
      .then((products) => setState({ products, loading: false, error: null }))
      .catch((error) => {
        if (error.name !== "AbortError") {
          setState({ products: [], loading: false, error });
        }
      });
    return () => controller.abort();
  }, [retryNonce]);

  function retry() {
    setState((current) => ({ ...current, loading: true, error: null }));
    setRetryNonce((value) => value + 1);
  }

  return { ...state, retry };
}

function usePublishedShowroomsList() {
  const [state, setState] = useState({ showrooms: [], loading: true, error: null });

  useEffect(() => {
    const controller = new AbortController();
    fetchPublishedShowrooms({ signal: controller.signal })
      .then((showrooms) => setState({ showrooms, loading: false, error: null }))
      .catch((error) => {
        if (error.name !== "AbortError") setState({ showrooms: [], loading: false, error });
      });
    return () => controller.abort();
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
          <Link className="public-catalog-link" to={`/showrooms/${encodeURIComponent(showroom.slug || showroom.id)}`}>
            <span className="public-catalog-thumb" aria-hidden="true"><Box /></span>
            <div className="public-catalog-main">
              <div className="public-catalog-meta">
                <Badge className="public-content-badge" size="sm" variant="info">{t("status.PUBLISHED", { ns: "common" })}</Badge>
                <span>{t("showrooms.placementsCount", { count: showroom.placements?.length ?? 0 })}</span>
              </div>
              <h2>{showroom.name}</h2>
              <p>{showroom.description ?? t("showrooms.fallbackDescription")}</p>
            </div>
            <span className="public-catalog-action">{t("showrooms.enterShowroom")} <ArrowRight aria-hidden="true" /></span>
          </Link>
        </article>
      ))}
    </div>
  );
}
