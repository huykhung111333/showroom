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
import {
  ArrowRight,
  Box,
  Check,
  ChevronLeft,
  MapPinned,
  MousePointerClick,
  Share2,
} from "lucide-react";
import { Badge } from "../components/ui/Badge";
import { ProductViewerExperience } from "../viewer/ProductViewerExperience";
import { ShowroomV2Viewer } from "../showroom-v2/viewer/ShowroomV2Viewer";
import { Breadcrumbs } from "./components/Breadcrumbs";
import { PublicStatus } from "./components/PublicStatus";
import { ProductDetailPage } from "./ProductDetailPage";
import { ShowroomDetailPage } from "./ShowroomDetailPage";
import { matchesProductQuery, matchesShowroomQuery, matchesSpaceType } from "./catalogFilters";
import { fetchPublishedProductConfig, fetchPublishedProducts, fetchPublishedShowrooms } from "./publicApi";

const SPACE_TYPE_OPTIONS = [
  { value: "", label: "All space types" },
  { value: "INFINITE_STUDIO", label: "Infinite Studio" },
  { value: "BOUNDED_ROOM", label: "Bounded Room" },
  { value: "TEMPLATE", label: "Template" },
];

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
  const location = useLocation();
  const variant = location.pathname === "/" ? "landing" : "content";
  return (
    <div className={`public-site public-site--${variant}`}>
      <PublicHeader />
      <main>
        <Outlet />
      </main>
      <footer className="public-footer">Interactive 3D product experiences, built for the web.</footer>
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
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const previewToken = searchParams.get("preview");
  return (
    <ViewerShell backLabel="< Back to product" backTo={`/products/${encodeURIComponent(id)}`}>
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
  return (
    <header className="public-header">
      <Link className="public-brand" to="/">
        SHOWROOM / 3D
      </Link>
      <nav aria-label="Main navigation">
        <NavLink end to="/">
          Home
        </NavLink>
        <NavLink to="/products">
          Products
        </NavLink>
        <NavLink to="/showrooms">
          Showrooms
        </NavLink>
      </nav>
    </header>
  );
}

function LandingPage() {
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
            Interactive showroom platform
          </Badge>
          <h1>Interactive 3D Product Experiences</h1>
          <p>
            Present products in immersive 3D with guided tours, hotspots,
            configurable materials, screenshots, and shareable views.
          </p>
          <form className="public-landing-hero-search" onSubmit={handleHeroSearchSubmit} role="search">
            <input
              aria-label="Search products"
              onChange={(event) => setHeroQuery(event.target.value)}
              placeholder="Search products..."
              type="search"
              value={heroQuery}
            />
            <button type="submit">Search</button>
          </form>
          <div className="public-landing-actions">
            <Link className="public-landing-button public-landing-button--primary" to="/products">
              Khám phá sản phẩm
              <ArrowRight aria-hidden="true" />
            </Link>
            <Link className="public-landing-button public-landing-button--secondary" to="/showrooms">
              Khám phá showroom
              <ArrowRight aria-hidden="true" />
            </Link>
          </div>
          <div className="public-landing-status" aria-label="Platform capabilities">
            <span><Check aria-hidden="true" /> Browser-based 3D</span>
            <span><Check aria-hidden="true" /> Shareable configurations</span>
            <span><Check aria-hidden="true" /> Guided product stories</span>
          </div>
        </div>
        <ProductsPreview productsState={productsState} />
      </section>

      <section className="public-landing-section" aria-labelledby="landing-features">
        <div className="public-landing-section-heading">
          <p>Built for product storytelling</p>
          <h2 id="landing-features">A clearer way to present every detail.</h2>
          <span>
            Give teams and customers one focused experience for exploring products,
            understanding key features, and sharing configured views.
          </span>
        </div>
        <div className="public-landing-feature-grid">
          <FeatureCard
            icon={Box}
            title="Immersive 3D viewing"
            description="Inspect products from every angle in a responsive browser-based viewer."
          />
          <FeatureCard
            icon={MapPinned}
            title="Guided product tours"
            description="Lead viewers through an intentional sequence of product highlights."
          />
          <FeatureCard
            icon={MousePointerClick}
            title="Interactive hotspots"
            description="Connect precise product details with clear contextual information."
          />
          <FeatureCard
            icon={Share2}
            title="Shareable configurations"
            description="Capture screenshots and share links that preserve the selected product view."
          />
        </div>
      </section>

      <section className="public-landing-section public-landing-value">
        <div>
          <p className="public-landing-kicker">Designed for internal demos</p>
          <h2>Move from product list to meaningful review, without the handoff friction.</h2>
        </div>
        <ul>
          <li><Check aria-hidden="true" /> Consistent product presentation</li>
          <li><Check aria-hidden="true" /> Faster visual review</li>
          <li><Check aria-hidden="true" /> Fewer manual links</li>
        </ul>
      </section>

      <section className="public-landing-section" aria-labelledby="landing-products">
        <div className="public-landing-section-heading">
          <p>Products</p>
          <h2 id="landing-products">Jump straight into product viewing.</h2>
          <span>Browse the published product catalog.</span>
        </div>
        <ProductState state={productsState} limit={3} />
      </section>

      <section className="public-landing-section" aria-labelledby="landing-showrooms">
        <div className="public-landing-section-heading">
          <p>Showrooms</p>
          <h2 id="landing-showrooms">Walk through multi-product spaces.</h2>
          <span>Browse the published showroom catalog.</span>
        </div>
        <ShowroomPreviewState limit={3} state={showroomsState} />
      </section>

      <section className="public-landing-cta">
        <p>Ready to explore?</p>
        <h2>See products in a viewer built for interaction.</h2>
        <Link className="public-landing-button public-landing-button--primary" to="/products">
          View all products
          <ArrowRight aria-hidden="true" />
        </Link>
      </section>
    </div>
  );
}

function ProductsPreview({ productsState }) {
  const featuredProducts = productsState.products.slice(0, 3);

  return (
    <div className="public-landing-preview" aria-label="Published products preview">
      <div className="public-landing-preview-bar">
        <span>Published products</span>
        <span className="public-landing-preview-status">Live</span>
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
        {productsState.loading && <span>Loading published products...</span>}
        {productsState.error && <span>Browse the product catalog to get started.</span>}
        {!productsState.loading && !productsState.error && featuredProducts.length === 0 && (
          <span>No published products are currently available.</span>
        )}
        {featuredProducts.map((product) => (
          <Link className="public-landing-product-card" key={product.id} to={`/products/${encodeURIComponent(product.id)}`}>
            <span>
              <strong>{product.name}</strong>
              <small>View product</small>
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
    <section className="public-section public-page-intro">
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Products" }]} />
      <div className="public-section-heading">
        <Badge className="public-content-badge" variant="info">Published catalog</Badge>
        <h1>Explore our products</h1>
        <p>Discover published products in the interactive 3D viewer.</p>
      </div>
      <div className="public-catalog-search">
        <input
          aria-label="Search products"
          onChange={handleQueryChange}
          placeholder="Search products..."
          type="search"
          value={query}
        />
      </div>
      <ProductState query={query} state={productsState} />
    </section>
  );
}

function ShowroomsPage() {
  const state = usePublishedShowroomsList();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get("q") ?? "";
  const spaceType = searchParams.get("type") ?? "";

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
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Showrooms" }]} />
      <div className="public-section-heading">
        <Badge className="public-content-badge" variant="info">Published spaces</Badge>
        <h1>Explore showrooms</h1>
        <p>Walk through multi-product 3D spaces.</p>
      </div>
      <div className="public-catalog-search">
        <input
          aria-label="Search showrooms"
          onChange={(event) => updateParam("q", event.target.value)}
          placeholder="Search showrooms..."
          type="search"
          value={query}
        />
        <select aria-label="Filter by space type" onChange={(event) => updateParam("type", event.target.value)} value={spaceType}>
          {SPACE_TYPE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </div>
      {state.loading && <PublicStatus>Loading showrooms...</PublicStatus>}
      {state.error && <PublicStatus error>Unable to load showrooms.</PublicStatus>}
      {!state.loading && !state.error && filteredShowrooms.length === 0 && (
        <PublicStatus>
          {isFiltered ? "No showrooms match your search." : "No published showrooms are currently available."}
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
                    <Badge className="public-content-badge" size="sm" variant="info">Published</Badge>
                    <span>{showroom.placements?.length ?? 0} placements</span>
                  </div>
                  <h2>{showroom.name}</h2>
                  <p>{showroom.description ?? "Walk through this showroom."}</p>
                </div>
                <span className="public-catalog-action">Enter showroom <ArrowRight aria-hidden="true" /></span>
              </Link>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function PublicProductViewerPage({ productId, previewToken }) {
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
    return <ViewerStatus>Loading product...</ViewerStatus>;
  }

  if (state.error || !state.product) {
    return <ViewerStatus error>Product not found.</ViewerStatus>;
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
  return (
    <div className="public-catalog-list" aria-busy="true" aria-label="Loading products">
      {Array.from({ length: 4 }).map((_, i) => (
        <article key={i} className="public-catalog-card" aria-hidden="true">
          <span className="public-catalog-thumb skeleton" />
          <div className="public-catalog-main">
            <div className="public-catalog-meta">
              <span className="skeleton" style={{ width: "2.4rem", height: "0.8rem" }} />
              <span className="skeleton" style={{ width: "5rem", height: "1.1rem", borderRadius: "999px" }} />
            </div>
            <span className="skeleton" style={{ width: "48%", height: "1.6rem" }} />
            <span className="skeleton" style={{ width: "90%", height: "0.85rem" }} />
            <span className="skeleton" style={{ width: "62%", height: "0.85rem" }} />
          </div>
          <span className="public-catalog-action skeleton" />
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
    return <PublicStatus error>Unable to load products. Please try again shortly.</PublicStatus>;
  }

  const filtered = query ? state.products.filter((product) => matchesProductQuery(product, query)) : state.products;
  const products = limit ? filtered.slice(0, limit) : filtered;
  if (products.length === 0) {
    return (
      <PublicStatus>
        {query ? "No products match your search." : "No published products are currently available."}
      </PublicStatus>
    );
  }

  return (
    <div className="public-catalog-list">
      {products.map((product, index) => (
        <article className="public-catalog-card" key={product.id}>
          <Link
            className="public-catalog-link"
            to={`/products/${encodeURIComponent(product.id)}`}
          >
            <span className="public-catalog-thumb" aria-hidden="true">
              {product.thumbnailUrl ? (
                <img src={product.thumbnailUrl} alt="" loading="lazy" />
              ) : (
                <Box />
              )}
            </span>
            <div className="public-catalog-main">
              <div className="public-catalog-meta">
                <span>{String(index + 1).padStart(2, "0")}</span>
                <Badge className="public-content-badge" size="sm" variant="info">
                  Published
                </Badge>
                <span>{product.id}</span>
              </div>
              <h2>{product.name}</h2>
              <p>{product.description ?? "Explore this product in detail."}</p>
            </div>
            <span className="public-catalog-action">
              View product <ArrowRight aria-hidden="true" />
            </span>
          </Link>
        </article>
      ))}
    </div>
  );
}

function NotFoundPage() {
  return (
    <PublicStatus error>
      Page not found. <Link to="/">Return home</Link>
    </PublicStatus>
  );
}

function usePublishedProducts() {
  const [state, setState] = useState({ products: [], loading: true, error: null });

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
  }, []);

  return state;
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
  if (state.loading) {
    return <ProductGridSkeleton />;
  }

  if (state.error) {
    return <PublicStatus error>Unable to load showrooms. Please try again shortly.</PublicStatus>;
  }

  const showrooms = limit ? state.showrooms.slice(0, limit) : state.showrooms;
  if (showrooms.length === 0) {
    return <PublicStatus>No published showrooms are currently available.</PublicStatus>;
  }

  return (
    <div className="public-catalog-list">
      {showrooms.map((showroom) => (
        <article className="public-catalog-card" key={showroom.id}>
          <Link className="public-catalog-link" to={`/showrooms/${encodeURIComponent(showroom.slug || showroom.id)}`}>
            <span className="public-catalog-thumb" aria-hidden="true"><Box /></span>
            <div className="public-catalog-main">
              <div className="public-catalog-meta">
                <Badge className="public-content-badge" size="sm" variant="info">Published</Badge>
                <span>{showroom.placements?.length ?? 0} placements</span>
              </div>
              <h2>{showroom.name}</h2>
              <p>{showroom.description ?? "Walk through this showroom."}</p>
            </div>
            <span className="public-catalog-action">Enter showroom <ArrowRight aria-hidden="true" /></span>
          </Link>
        </article>
      ))}
    </div>
  );
}
