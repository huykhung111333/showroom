import { useEffect, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Box,
  Check,
  ChevronRight,
  MapPinned,
  MousePointerClick,
  Share2,
} from "lucide-react";
import { Badge } from "../components/ui/Badge";
import { fetchPublishedProduct, fetchPublishedProducts } from "./publicApi";
import { ShowroomsListPage } from "../showroom-v2/ShowroomsListPage";

export default function PublicWebsite() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const route = parsePublicRoute(pathname);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "auto";

    const handleLocationChange = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", handleLocationChange);
    window.addEventListener("app:navigate", handleLocationChange);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("popstate", handleLocationChange);
      window.removeEventListener("app:navigate", handleLocationChange);
    };
  }, []);

  return (
    <div className={`public-site public-site--${route.kind === "landing" ? "landing" : "content"}`}>
      <PublicHeader route={route} />
      <main>
        {route.kind === "landing" && <LandingPage />}
        {route.kind === "products" && <ProductsPage />}
        {route.kind === "product" && (
          <ProductDetailPage key={route.productId} productId={route.productId} />
        )}
        {route.kind === "showrooms" && <ShowroomsListPage />}
        {route.kind === "not-found" && <NotFoundPage />}
      </main>
      <footer className="public-footer">Interactive 3D product experiences, built for the web.</footer>
    </div>
  );
}

function PublicHeader({ route }) {
  const productsActive = route.kind === "products" || route.kind === "product";

  return (
    <header className="public-header">
      <a className="public-brand" href="/" onClick={handleInternalNavigation}>
        SHOWROOM / 3D
      </a>
      <nav aria-label="Main navigation">
        <a
          aria-current={route.kind === "landing" ? "page" : undefined}
          href="/"
          onClick={handleInternalNavigation}
        >
          Home
        </a>
        <a
          aria-current={productsActive ? "page" : undefined}
          href="/products"
          onClick={handleInternalNavigation}
        >
          Products
        </a>
        <a
          aria-current={route.kind === "showrooms" ? "page" : undefined}
          href="/showrooms"
          onClick={handleInternalNavigation}
        >
          Showrooms
        </a>
      </nav>
    </header>
  );
}

function LandingPage() {
  const productsState = usePublishedProducts();
  const firstProduct = productsState.products[0];
  const demoHref = firstProduct
    ? `/showroom/${encodeURIComponent(firstProduct.id)}`
    : "/products";

  return (
    <div className="public-landing">
      <section className="public-landing-hero">
        <div className="public-landing-hero-copy">
          <Badge className="public-landing-badge" variant="info">
            Interactive showroom platform
          </Badge>
          <h1>Interactive 3D Product Experiences</h1>
          <p>
            Present products in immersive showrooms with guided tours, hotspots,
            configurable materials, screenshots, and shareable views.
          </p>
          <div className="public-landing-actions">
            <a
              className="public-landing-button public-landing-button--primary"
              href="/products"
              onClick={handleInternalNavigation}
            >
              Explore products
              <ArrowRight aria-hidden="true" />
            </a>
            <a
              className="public-landing-button public-landing-button--secondary"
              href={demoHref}
              onClick={firstProduct ? undefined : handleInternalNavigation}
            >
              {firstProduct ? "Open live showroom" : "View products"}
            </a>
          </div>
          <div className="public-landing-status" aria-label="Platform capabilities">
            <span><Check aria-hidden="true" /> Browser-based 3D</span>
            <span><Check aria-hidden="true" /> Shareable configurations</span>
            <span><Check aria-hidden="true" /> Guided product stories</span>
          </div>
        </div>
        <ShowroomPreview productsState={productsState} />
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
            description="Inspect products from every angle in a responsive browser-based showroom."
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
          <li><Check aria-hidden="true" /> Clear public-to-showroom flow</li>
        </ul>
      </section>

      <section className="public-landing-cta">
        <p>Ready to explore?</p>
        <h2>See products in a showroom built for interaction.</h2>
        <a
          className="public-landing-button public-landing-button--primary"
          href="/products"
          onClick={handleInternalNavigation}
        >
          View all products
          <ArrowRight aria-hidden="true" />
        </a>
      </section>
    </div>
  );
}

function ShowroomPreview({ productsState }) {
  const featuredProducts = productsState.products.slice(0, 3);

  return (
    <div className="public-landing-preview" aria-label="Published showroom preview">
      <div className="public-landing-preview-bar">
        <span>Live showroom preview</span>
        <span className="public-landing-preview-status">Published</span>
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
          <a
            className="public-landing-product-card"
            href={`/products/${encodeURIComponent(product.id)}`}
            key={product.id}
            onClick={handleInternalNavigation}
          >
            <span>
              <strong>{product.name}</strong>
              <small>Interactive product experience</small>
            </span>
            <ArrowRight aria-hidden="true" />
          </a>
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

  return (
    <section className="public-section public-page-intro">
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Products" }]} />
      <div className="public-section-heading">
        <Badge className="public-content-badge" variant="info">Published catalog</Badge>
        <h1>Explore our products</h1>
        <p>
          Discover published product experiences, review the details, then enter the
          interactive showroom.
        </p>
      </div>
      <ProductState state={productsState} />
    </section>
  );
}

function ProductDetailPage({ productId }) {
  const [state, setState] = useState({ product: null, loading: true, error: null });

  useEffect(() => {
    const controller = new AbortController();

    fetchPublishedProduct(productId, { signal: controller.signal })
      .then((product) => setState({ product, loading: false, error: null }))
      .catch((error) => {
        if (error.name !== "AbortError") {
          setState({ product: null, loading: false, error });
        }
      });

    return () => controller.abort();
  }, [productId]);

  if (state.loading) {
    return <PublicStatus>Loading product...</PublicStatus>;
  }

  if (state.error) {
    return (
      <PublicStatus error>
        {state.error.status === 404 ? "This product is not available." : "Unable to load this product."}
      </PublicStatus>
    );
  }

  return (
    <article className="product-detail">
      <Breadcrumbs
        items={[
          { label: "Products", href: "/products" },
          { label: state.product.name },
        ]}
      />
      <div className="product-detail-content">
        <div>
          <Badge className="public-content-badge" variant="info">
            Interactive product experience
          </Badge>
          <h1>{state.product.name}</h1>
          <p className="product-detail-description">
            {state.product.description ?? "Discover this product in the interactive showroom."}
          </p>
          <div className="product-detail-actions">
            <a
              className="public-content-button public-content-button--primary"
              href={`/showroom/${encodeURIComponent(state.product.id)}`}
            >
              Enter showroom
              <ArrowUpRight aria-hidden="true" />
            </a>
            <a
              className="public-content-button public-content-button--secondary"
              href="/products"
              onClick={handleInternalNavigation}
            >
              Back to products
            </a>
          </div>
        </div>
        <aside className="product-detail-next" aria-label="Showroom capabilities">
          <span>Next: interactive showroom</span>
          <ul>
            <li><Check aria-hidden="true" /> Inspect the product in 3D</li>
            <li><Check aria-hidden="true" /> Explore materials and environments</li>
            <li><Check aria-hidden="true" /> Follow hotspots and guided tours</li>
            <li><Check aria-hidden="true" /> Capture and share configured views</li>
          </ul>
        </aside>
      </div>
    </article>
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

function ProductState({ state, limit }) {
  if (state.loading) {
    return <ProductGridSkeleton />;
  }

  if (state.error) {
    return <PublicStatus error>Unable to load products. Please try again shortly.</PublicStatus>;
  }

  const products = limit ? state.products.slice(0, limit) : state.products;
  if (products.length === 0) {
    return <PublicStatus>No published products are currently available.</PublicStatus>;
  }

  return (
    <div className="public-catalog-list">
      {products.map((product, index) => (
        <article className="public-catalog-card" key={product.id}>
          <a
            className="public-catalog-link"
            href={`/products/${encodeURIComponent(product.id)}`}
            onClick={handleInternalNavigation}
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
              View details <ArrowRight aria-hidden="true" />
            </span>
          </a>
        </article>
      ))}
    </div>
  );
}

function Breadcrumbs({ items }) {
  return (
    <nav className="public-breadcrumbs" aria-label="Breadcrumb">
      <ol>
        {items.map((item, index) => {
          const current = index === items.length - 1;
          return (
            <li key={`${item.label}-${index}`}>
              {index > 0 && <ChevronRight aria-hidden="true" />}
              {item.href ? (
                <a href={item.href} onClick={handleInternalNavigation}>{item.label}</a>
              ) : (
                <span aria-current={current ? "page" : undefined}>{item.label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function NotFoundPage() {
  return (
    <PublicStatus error>
      Page not found. <a href="/" onClick={handleInternalNavigation}>Return home</a>
    </PublicStatus>
  );
}

function PublicStatus({ children, error = false }) {
  return (
    <div className={`public-status${error ? " public-status-error" : ""}`} role={error ? "alert" : "status"}>
      {children}
    </div>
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

function parsePublicRoute(pathname) {
  if (pathname === "/") return { kind: "landing" };
  if (pathname === "/products" || pathname === "/products/") return { kind: "products" };
  const productMatch = pathname.match(/^\/products\/([^/]+)\/?$/);
  if (productMatch) return { kind: "product", productId: decodeURIComponent(productMatch[1]) };
  if (pathname === "/showrooms" || pathname === "/showrooms/") return { kind: "showrooms" };
  return { kind: "not-found" };
}

function handleInternalNavigation(event) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }

  event.preventDefault();
  window.history.pushState(null, "", event.currentTarget.href);
  window.dispatchEvent(new Event("app:navigate"));
}
