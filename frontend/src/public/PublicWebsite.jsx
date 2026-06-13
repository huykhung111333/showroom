import { useEffect, useState } from "react";
import { fetchPublishedProduct, fetchPublishedProducts } from "./publicApi";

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
    <div className="public-site">
      <PublicHeader />
      <main>
        {route.kind === "landing" && <LandingPage />}
        {route.kind === "products" && <ProductsPage />}
        {route.kind === "product" && (
          <ProductDetailPage key={route.productId} productId={route.productId} />
        )}
        {route.kind === "not-found" && <NotFoundPage />}
      </main>
      <footer className="public-footer">Interactive product stories, built for the web.</footer>
    </div>
  );
}

function PublicHeader() {
  return (
    <header className="public-header">
      <a className="public-brand" href="/" onClick={handleInternalNavigation}>
        FORM / SPACE
      </a>
      <nav aria-label="Main navigation">
        <a href="/" onClick={handleInternalNavigation}>Home</a>
        <a href="/products" onClick={handleInternalNavigation}>Products</a>
      </nav>
    </header>
  );
}

function LandingPage() {
  const productsState = usePublishedProducts();

  return (
    <>
      <section className="public-hero">
        <p className="public-eyebrow">Digital showroom</p>
        <h1>Products worth experiencing from every angle.</h1>
        <p className="public-lede">
          Discover considered forms, rich materials, and interactive 3D presentations
          designed to bring every detail closer.
        </p>
        <a className="public-button" href="/products" onClick={handleInternalNavigation}>
          Browse the collection
        </a>
      </section>
      <section className="public-section" aria-labelledby="featured-products">
        <div className="public-section-heading">
          <p className="public-eyebrow">Featured</p>
          <h2 id="featured-products">Published products</h2>
        </div>
        <ProductState state={productsState} limit={3} />
      </section>
    </>
  );
}

function ProductsPage() {
  const productsState = usePublishedProducts();

  return (
    <section className="public-section public-page-intro">
      <div className="public-section-heading">
        <p className="public-eyebrow">Collection</p>
        <h1>Explore our products</h1>
        <p>Every published piece is available to inspect in an interactive showroom.</p>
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
      <p className="public-eyebrow">Product detail</p>
      <h1>{state.product.name}</h1>
      <p className="product-detail-description">
        {state.product.description ?? "Discover this product in the interactive showroom."}
      </p>
      <div className="product-detail-actions">
        <a className="public-button" href={`/showroom/${encodeURIComponent(state.product.id)}`}>
          Explore in 3D
        </a>
        <a className="public-text-link" href="/products" onClick={handleInternalNavigation}>
          Back to products
        </a>
      </div>
    </article>
  );
}

function ProductState({ state, limit }) {
  if (state.loading) {
    return <PublicStatus>Loading products...</PublicStatus>;
  }

  if (state.error) {
    return <PublicStatus error>Unable to load products. Please try again shortly.</PublicStatus>;
  }

  const products = limit ? state.products.slice(0, limit) : state.products;
  if (products.length === 0) {
    return <PublicStatus>No published products are currently available.</PublicStatus>;
  }

  return (
    <div className="product-grid">
      {products.map((product, index) => (
        <article className="product-card" key={product.id}>
          <div className="product-card-number">{String(index + 1).padStart(2, "0")}</div>
          <div>
            <h2>{product.name}</h2>
            <p>{product.description ?? "Explore this product in detail."}</p>
          </div>
          <a href={`/products/${encodeURIComponent(product.id)}`} onClick={handleInternalNavigation}>
            View product <span aria-hidden="true">+</span>
          </a>
        </article>
      ))}
    </div>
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
  const match = pathname.match(/^\/products\/([^/]+)\/?$/);
  if (match) return { kind: "product", productId: decodeURIComponent(match[1]) };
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
