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
  Bookmark,
  Box,
  ChevronLeft,
  ExternalLink,
  Eye,
  Flame,
  Grid2X2,
  List,
  Search,
  MapPinned,
  MousePointerClick,
  Pause,
  Play,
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
const ReleaseNotesDialog = lazy(() => import("../release-notes/ReleaseNotesDialog.jsx").then((m) => ({ default: m.ReleaseNotesDialog })));
import { getUnseenReleaseNoteIds, markReleaseNotesSeen } from "../release-notes/releaseNoteVisibility.js";
import { PublicAccountNav } from "./components/PublicAccountNav.jsx";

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
  const location = useLocation();
  const variant = location.pathname === "/" ? "landing" : "content";
  return (
    <div className={`public-site public-site--${variant}`}>
      <PublicHeader />
      <main id="public-main">
        <Outlet />
      </main>
      <PublicFooter />
    </div>
  );
}

function PublicFooter() {
  const { t } = useTranslation("public");
  const year = new Date().getFullYear();

  return (
    <footer className="public-footer">
      <div className="public-footer__main">
        <div className="public-footer__brand">
          <Link to="/">SHOWROOM / 3D</Link>
          <p>{t("footer.tagline")}</p>
        </div>
        <nav className="public-footer__navigation" aria-label={t("footer.navigationLabel")}>
          <h2 className="public-footer__heading">{t("footer.explore")}</h2>
          <Link to="/">{t("nav.home")}</Link>
          <Link to="/products">{t("nav.products")}</Link>
          <Link to="/showrooms">{t("nav.showrooms")}</Link>
          <Link to="/account/login">{t("nav.account")}</Link>
        </nav>
        <section className="public-footer__studio">
          <h2 className="public-footer__heading">{t("footer.studioLabel")}</h2>
          <p>{t("footer.studioDescription")}</p>
          <Link to="/products">{t("footer.studioLink")}</Link>
        </section>
        <section className="public-footer__contact">
          <h2 className="public-footer__heading">{t("footer.contactLabel")}</h2>
          <p>{t("footer.contactDescription")}</p>
          <Link to="/showrooms">{t("footer.contactLink")}</Link>
        </section>
        <Link className="public-footer__cta" to="/showrooms">
          {t("footer.cta")}
          <ArrowRight aria-hidden="true" />
        </Link>
      </div>
      <div className="public-footer__meta">
        <span>{t("footer.copyright", { year })}</span>
        <a href="#public-main">{t("footer.backToTop")}</a>
      </div>
    </footer>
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
      <PublicAccountNav labels={{
        account: t("nav.account"), login: t("nav.login"), profile: t("nav.profile"), security: t("nav.security"),
        favorites: t("nav.favorites"), history: t("nav.history"), community: t("nav.community"), privacy: t("nav.privacy"), logout: t("nav.logout"),
      }} />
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
  const [activeHeroIndex, setActiveHeroIndex] = useState(0);
  const landingShowrooms = selectLandingShowrooms(showroomsState.showrooms);
  const heroShowrooms = landingShowrooms.slice(0, 4);
  const heroSlides = buildHeroCarouselSlides(heroShowrooms);
  const resolvedHeroIndex = heroSlides.length > 0 ? activeHeroIndex % heroSlides.length : 0;
  const featuredShowroom = heroSlides[resolvedHeroIndex]?.showroom;
  const featuredShowroomTo = showroomEnterHref(featuredShowroom);
  const releaseNotesState = usePublishedReleaseNotes(100);
  const [releaseNotesDismissed, setReleaseNotesDismissed] = useState(false);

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
      {releaseNotesOpen ? <Suspense fallback={null}>
        <ReleaseNotesDialog
          labels={{
            eyebrow: t("releaseNotes.eyebrow"),
            title: t("releaseNotes.title"),
            latest: t("releaseNotes.latest"),
            history: t("releaseNotes.history"),
            showHistory: t("releaseNotes.showHistory", { count: Math.max(releaseNotesState.notes.length - 1, 0) }),
            hideHistory: t("releaseNotes.hideHistory"),
            close: t("releaseNotes.close"),
            acknowledge: t("releaseNotes.acknowledge"),
          }}
          notes={releaseNotesState.notes}
          onClose={() => {
            markReleaseNotesSeen(releaseNotesState.notes.map((note) => note.id));
            setReleaseNotesDismissed(true);
          }}
          open
        />

      </Suspense> : null}      <section className="public-landing-hero">
        <span className="public-landing-hero-index" aria-hidden="true">
          {String(resolvedHeroIndex + 1).padStart(2, "0")} / {String(Math.max(heroSlides.length, 1)).padStart(2, "0")}
        </span>
        <div className="public-landing-hero-copy">
          <Badge className="public-landing-badge" variant="info">
            {t("landing.heroEyebrow")}
          </Badge>
          <h1><span>{t("landing.heroTitleLive")}</span></h1>
          <p>{t("landing.heroDescriptionLive")}</p>
          <div className="public-landing-actions">
            <Link className="public-landing-button public-landing-button--primary" to={featuredShowroomTo} aria-label={featuredShowroom ? t("landing.ctaFeaturedShowroom") : undefined}>
              {featuredShowroom ? t("landing.ctaEnterShowroom") : t("landing.ctaExploreShowrooms")}
              <ArrowRight aria-hidden="true" />
            </Link>
            <Link className="public-landing-button public-landing-button--secondary" to="/products">
              {t("landing.ctaExploreProducts")}
              <ArrowRight aria-hidden="true" />
            </Link>
          </div>
          <form className="public-landing-hero-search" onSubmit={handleHeroSearchSubmit} role="search">
            <Search aria-hidden="true" />
            <input id="public-landing-hero-search" name="q" aria-label={t("landing.searchAriaLabel")} autoComplete="off" onChange={(event) => setHeroQuery(event.target.value)} placeholder={t("landing.searchPlaceholder")} type="search" value={heroQuery} />
            <button type="submit">{t("landing.searchButton")}</button>
          </form>
        </div>
        <LandingHeroCarousel
          activeIndex={resolvedHeroIndex}
          onActiveIndexChange={setActiveHeroIndex}
          slides={heroSlides}
        />
      </section>

      {landingShowrooms.length > 0 ? (
        <LandingRevealSection className="public-landing-section public-landing-showrooms" aria-labelledby="landing-showrooms">
          <div className="public-landing-section-heading">
            <p>{t("landing.showroomsKicker")}</p>
            <h2 id="landing-showrooms">{t("landing.showroomsTitle")}</h2>
            <span>{t("landing.showroomsDescription")}</span>
          </div>
          <ShowroomMosaic showrooms={landingShowrooms.slice(0, 3)} />
        </LandingRevealSection>
      ) : null}

      <LandingRevealSection className="public-landing-section public-landing-products" aria-labelledby="landing-products">
        <div className="public-landing-section-heading">
          <p>{t("landing.productsKicker")}</p>
          <h2 id="landing-products">{t("landing.productsTitle")}</h2>
          <span>{t("landing.productsDescription")}</span>
        </div>
        <LandingProductState showroom={landingShowrooms[0]} state={productsState} />
      </LandingRevealSection>

      <LandingRevealSection className="public-landing-section public-landing-discovery" aria-labelledby="landing-discovery">
        <div className="public-landing-section-heading">
          <p>{t("landing.discoveryKicker")}</p>
          <h2 id="landing-discovery">{t("landing.discoveryTitle")}</h2>
          <span>{t("landing.discoveryDescription")}</span>
        </div>
        <ul className="public-landing-discovery__list">
          <li>
            <Link to="/products">
              <Box aria-hidden="true" />
              <span>{t("landing.discoveryProductKicker")}</span>
              <h3>{t("landing.discoveryProductTitle")}</h3>
              <p>{t("landing.discoveryProductDescription")}</p>
              <strong>{t("landing.discoveryProductCta")} <ArrowRight aria-hidden="true" /></strong>
            </Link>
          </li>
          <li>
            <Link to="/showrooms">
              <MapPinned aria-hidden="true" />
              <span>{t("landing.discoveryShowroomKicker")}</span>
              <h3>{t("landing.discoveryShowroomTitle")}</h3>
              <p>{t("landing.discoveryShowroomDescription")}</p>
              <strong>{t("landing.discoveryShowroomCta")} <ArrowRight aria-hidden="true" /></strong>
            </Link>
          </li>
          <li>
            <Link to="#landing-journey">
              <MousePointerClick aria-hidden="true" />
              <span>{t("landing.discoveryJourneyKicker")}</span>
              <h3>{t("landing.discoveryJourneyTitle")}</h3>
              <p>{t("landing.discoveryJourneyDescription")}</p>
              <strong>{t("landing.discoveryJourneyCta")} <ArrowRight aria-hidden="true" /></strong>
            </Link>
          </li>
        </ul>
      </LandingRevealSection>

      <LandingRevealSection className="public-landing-section public-landing-journey" aria-labelledby="landing-journey">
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
      </LandingRevealSection>

      <LandingRevealSection className="public-landing-cta">
        <p>{t("landing.ctaKicker")}</p>
        <h2>{t("landing.ctaTitle")}</h2>
        <Link className="public-landing-button public-landing-button--primary" to="/showrooms">
          {t("landing.ctaButton")}
          <ArrowRight aria-hidden="true" />
        </Link>
      </LandingRevealSection>
    </div>
  );
}

function LandingRevealSection({ children, className, ...props }) {
  const sectionRef = useRef(null);
  const [isRevealed, setIsRevealed] = useState(() => (
    typeof window === "undefined"
    || window.matchMedia("(prefers-reduced-motion: reduce)").matches
    || !("IntersectionObserver" in window)
  ));

  useEffect(() => {
    const section = sectionRef.current;
    if (
      !section
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches
      || !("IntersectionObserver" in window)
    ) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      setIsRevealed(entry.isIntersecting);
    }, { rootMargin: "0px 0px -5%", threshold: 0.05 });
    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  return (
    <section
      {...props}
      className={`${className} public-landing-reveal${isRevealed ? " is-revealed" : ""}`}
      ref={sectionRef}
    >
      {children}
    </section>
  );
}

const LANDING_HERO_FALLBACK_IMAGES = [
  "/images/landing/hero-showroom-fallback-v2.webp",
  "/images/landing/showroom-detail-v1.webp",
  "/images/landing/journey-space-v1.webp",
];

function buildHeroCarouselSlides(showrooms) {
  const slides = showrooms.flatMap((showroom) => {
    const imageUrls = [
      ...(showroom.gallery ?? []).map((image) => image?.url),
      showroom.visual?.isAutoGenerated ? null : showroom.thumbnailUrl,
    ].filter(Boolean);
    const uniqueImageUrls = [...new Set(imageUrls)].slice(0, 3);
    return uniqueImageUrls.map((imageUrl, imageIndex) => ({
      id: `${showroom.id}-${imageIndex}`,
      imageUrl,
      showroom,
    }));
  });

  const usedImageUrls = new Set(slides.map((slide) => slide.imageUrl));
  const anchorShowroom = showrooms[0] ?? null;
  for (const imageUrl of LANDING_HERO_FALLBACK_IMAGES) {
    if (slides.length >= 3) break;
    if (!usedImageUrls.has(imageUrl)) {
      slides.push({ id: `fallback-${slides.length}`, imageUrl, showroom: anchorShowroom });
      usedImageUrls.add(imageUrl);
    }
  }
  return slides;
}

function LandingHeroCarousel({ activeIndex, onActiveIndexChange, slides }) {
  const { t } = useTranslation("public");
  const [isPaused, setIsPaused] = useState(false);
  const [previousSlide, setPreviousSlide] = useState(null);
  const previousIndexRef = useRef(activeIndex);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ));
  const hasMultipleSlides = slides.length > 1;
  const slide = slides[activeIndex] ?? null;
  const showroom = slide?.showroom ?? null;

  useEffect(() => {
    const previousIndex = previousIndexRef.current;
    if (previousIndex !== activeIndex) {
      setPreviousSlide(slides[previousIndex] ?? null);
      previousIndexRef.current = activeIndex;
    }
  }, [activeIndex, slides]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handleChange = (event) => setPrefersReducedMotion(event.matches);
    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, []);

  useEffect(() => {
    if (!hasMultipleSlides || isPaused || prefersReducedMotion) return undefined;
    const timer = window.setInterval(() => {
      onActiveIndexChange((activeIndex + 1) % slides.length);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [activeIndex, hasMultipleSlides, isPaused, onActiveIndexChange, prefersReducedMotion, slides.length]);

  const imageUrl = slide?.imageUrl ?? "/images/landing/hero-showroom-fallback-v2.webp";
  const enterTo = showroomEnterHref(showroom);

  return (
    <section
      aria-label={t("landing.heroCarouselAriaLabel")}
      aria-roledescription="carousel"
      className="public-landing-hero__carousel public-landing-hero__visual"
    >
      <Link
        className="public-landing-hero__carousel-slide"
        to={enterTo}
        aria-label={showroom ? t("landing.featuredAriaLabel", { name: showroom.name }) : t("landing.ctaExploreShowrooms")}
      >
        {previousSlide ? (
          <img
            className="public-landing-hero__carousel-image public-landing-hero__carousel-image--previous"
            src={previousSlide.imageUrl}
            alt=""
            aria-hidden="true"
          />
        ) : null}
        <img
          className="public-landing-hero__carousel-image public-landing-hero__carousel-image--current"
          src={imageUrl}
          key={slide?.id ?? "fallback"}
          alt={showroom && imageUrl !== "/images/landing/hero-showroom-fallback-v2.webp" ? showroom.name : ""}
          decoding="async"
          fetchPriority="high"
          loading="eager"
          onError={(event) => {
            event.currentTarget.onerror = null;
            event.currentTarget.src = "/images/landing/hero-showroom-fallback-v2.webp";
            event.currentTarget.alt = "";
          }}
          onAnimationEnd={() => setPreviousSlide(null)}
        />
        <span className="public-landing-hero__caption">
          {showroom ? showroom.name : t("landing.ctaExploreShowrooms")}
        </span>
      </Link>
      {hasMultipleSlides ? (
        <div className="public-landing-hero__carousel-controls">
          <button
            aria-label={isPaused ? t("landing.heroCarouselPlay") : t("landing.heroCarouselPause")}
            aria-pressed={isPaused}
            onClick={() => setIsPaused((paused) => !paused)}
            type="button"
          >
            {isPaused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
          </button>
        </div>
      ) : null}
      {hasMultipleSlides ? (
        <div className="public-landing-hero__carousel-indicators" aria-label={t("landing.heroCarouselAriaLabel")}>
          {slides.map((item, index) => (
            <button
              aria-label={t("landing.heroCarouselSlide", { name: item.showroom?.name ?? t("landing.ctaExploreShowrooms") })}
              aria-current={index === activeIndex ? "true" : undefined}
              className={index === activeIndex ? "is-active" : ""}
              key={item.id}
              onClick={() => onActiveIndexChange(index)}
              type="button"
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function ShowroomMosaic({ showrooms }) {
  const { t } = useTranslation("public");
  return (
    <div className="public-landing-showroom-mosaic">
      {showrooms.map((showroom, showroomIndex) => {
        const enterTo = showroomEnterHref(showroom);
        return (
          <article className={`public-landing-showroom-mosaic__card public-landing-showroom-mosaic__card--${showroomIndex + 1}`} key={showroom.id}>
            <Link className="public-landing-showroom-mosaic__cover" to={enterTo}>
              <img src={showroom.thumbnailUrl} alt={showroom.name} decoding="async" loading="lazy" />
            </Link>
            <div className="public-landing-showroom-mosaic__details">
              <p>{t(`showroom.spaceType.${showroom.spaceType}`, { defaultValue: showroom.spaceType })}</p>
              <h3><Link to={enterTo}>{showroom.name}</Link></h3>
              <span>{t("landing.showroomPlacements", { count: showroom.placementCount ?? 0 })}</span>
            </div>
            <div className="public-landing-showroom-mosaic__gallery">
              {showroom.gallery.slice(0, 2).map((image) => (
                <img key={image.id} src={image.url} alt={image.altText ?? showroom.name} decoding="async" loading="lazy" />
              ))}
            </div>
          </article>
        );
      })}
    </div>
  );
}

function LandingProductState({ showroom, state }) {
  const { t } = useTranslation("public");
  if (state.loading) return <ProductGridSkeleton />;
  if (state.error) return <ProductsLoadError onRetry={state.retry} />;
  const products = state.products.slice(0, 2);
  if (products.length === 0) return <ProductsEmptyState query={state.query} />;
  const showroomHref = showroomEnterHref(showroom);
  const showroomName = showroom?.name ?? t("nav.showrooms");
  const showroomImage = showroom?.thumbnailUrl ?? "/images/landing/showroom-fallback-v1.webp";
  const showroomDescription = showroom
    ? t("landing.showroomPlacements", { count: showroom.placementCount ?? 0 })
    : t("landing.showroomFallbackDescription");
  return (
    <div className="public-landing-products-layout has-showroom-feature">
      <article className="public-landing-showroom-feature">
        <Link to={showroomHref}>
          <img src={showroomImage} alt={showroom ? showroomName : ""} decoding="async" loading="lazy" />
        </Link>
        <div>
          <p>{showroom ? t("landing.showroomStatus") : t("landing.showroomsKicker")}</p>
          <h3>{showroomName}</h3>
          <span>{showroomDescription}</span>
          <Link to={showroomHref}>{showroom ? t("landing.ctaEnterShowroom") : t("landing.ctaExploreShowrooms")} <ArrowRight aria-hidden="true" /></Link>
        </div>
      </article>
      {products.map((product, index) => (
        <article className={`public-landing-product-card public-landing-product-card--${index + 1}`} key={product.id}>
          <Link to={`/products/${encodeURIComponent(product.id)}`}>
            <PublicCardVisual url={product.thumbnailUrl} visual={product.visual} Fallback={Box} />
          </Link>
          <div>
            <h3>{product.name}</h3>
            <p>{product.description}</p>
            <Link to={getProductQuickViewUrl(product.id, new URLSearchParams())}>{t("products.viewProduct")} <ArrowRight aria-hidden="true" /></Link>
          </div>
        </article>
      ))}
    </div>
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
  const location = useLocation();
  useDocumentMeta({
    title: t(`documentTitles.${PUBLIC_DOCUMENT_TITLE_KEYS.products}`),
    description: t("products.description"),
    path: "/products",
  });
  const [searchParams, setSearchParams] = useSearchParams();
  const catalogState = readCatalogState(searchParams);
  const catalog = useCatalogPages(fetchPublishedProducts, catalogState);
  const previewProductId = searchParams.get("preview");
  const catalogUrl = getCatalogUrlWithoutPreview(searchParams);
  const historyPreviewProduct = getQuickViewHistoryProduct(location.state, previewProductId, catalogUrl);
  const useHistoryPreviewProduct = Boolean(historyPreviewProduct) && (catalog.loading || catalog.error);
  const productItems = useHistoryPreviewProduct ? [historyPreviewProduct] : catalog.items;
  const productsState = {
    ...catalog,
    products: productItems,
    total: useHistoryPreviewProduct ? Math.max(catalog.total, productItems.length) : catalog.total,
    loading: catalog.loading && !useHistoryPreviewProduct,
    // The card was returned by the public catalog immediately before this
    // history entry was created. Keep that safe, known projection available
    // while a background reload is interrupted; a direct/deep link still uses
    // the normal error state because it has no catalog history to restore.
    error: useHistoryPreviewProduct ? null : catalog.error,
  };
  const previewProduct = productsState.products.find((product) => product.id === previewProductId) ?? null;
  const previewProductName =
    location.state?.quickView?.productId === previewProductId && typeof location.state.quickView.productName === "string"
      ? location.state.quickView.productName
      : null;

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
          catalogSearchParams={searchParams}
          key={`preview:${previewProductId}`}
          onClose={handleClosePreview}
          product={previewProduct}
          productId={previewProductId}
          productName={previewProductName}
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
  function clearFilters() {
    setSearchParams((previous) => updateCatalogParams(previous, { q: "", type: "" }), { replace: true });
  }

  return (
    <section className="public-section public-page-intro public-showrooms-page">
      <ShowroomsPageHeader />
      <ShowroomsToolbar
        key={catalogState.q}
        isFiltered={isFiltered}
        onClearFilters={clearFilters}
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
      {state.loading && <ShowroomGridSkeleton />}
      {state.error && <ShowroomsLoadError onRetry={state.retry} />}
      {!state.loading && !state.error && state.showrooms.length === 0 && (
        <ShowroomsEmptyState filtered={isFiltered} onClearFilters={clearFilters} />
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

function ShowroomsToolbar({ isFiltered, onClearFilters, onQueryChange, onSortChange, onTypeChange, onViewChange, query, sort, sortOptions, spaceType, spaceTypeOptions, view }) {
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
      <div className="public-showrooms-toolbar__actions">
        <CatalogViewToggle onChange={onViewChange} value={view} />
        {isFiltered && (
          <button className="public-showrooms-toolbar__clear" onClick={onClearFilters} type="button">
            {t("showrooms.clearFilters")}
          </button>
        )}
      </div>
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
  const galleryKey = (showroom.gallery ?? []).map((image) => `${image.id}:${image.url}`).join("|");

  return (
    <article className="public-showrooms-card">
      <Link className={`public-showrooms-card__media public-showrooms-card__media--${String(showroom.spaceType ?? "default").toLowerCase().replaceAll("_", "-")}`} to={detailHref} aria-label={showroom.name}>
        <PublicCardVisual url={showroom.thumbnailUrl} visual={showroom.visual} Fallback={MapPinned} />
        <ShowroomCardGallery key={galleryKey} gallery={showroom.gallery} />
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
            <span>{t("showrooms.explore3d")}</span>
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

function ProductQuickViewModal({ catalogSearchParams, onClose, product, productId, productName: productNameHint }) {
  const { t } = useTranslation("public");
  const navigate = useNavigate();
  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);
  const previousFocusRef = useRef(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [state, setState] = useState({ product: null, loading: true, error: null });
  const productName = state.product?.name ?? product?.name ?? productNameHint ?? productId;
  const catalogUrl = getCatalogUrlWithoutPreview(catalogSearchParams);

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
  }, [productId, retryNonce]);

  function retry() {
    setState({ product: null, loading: true, error: null });
    setRetryNonce((value) => value + 1);
  }

  function handleDialogClick(event) {
    if (event.target === event.currentTarget) onClose();
  }

  function openFullViewer(event) {
    event.preventDefault();
    // Push (not replace): the Quick View modal already pushed a history
    // entry (`?preview=id`), so browser Back from the full viewer should
    // land back on the modal, not skip past it to the plain catalog.
    navigate(`/products/${encodeURIComponent(productId)}/view`, {
      state: {
        backTo: catalogUrl,
        backLabel: t("viewerGate.backToProducts"),
      },
    });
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
          <h2>{productName}</h2>
          <div className="public-product-quick-view__actions">
            <Link
              className="public-product-quick-view__full"
              onClick={openFullViewer}
              to={`/products/${encodeURIComponent(productId)}/view`}
            >
              <ExternalLink aria-hidden="true" />
              <span>{t("quickView.openFullViewer")}</span>
            </Link>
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
        <div className="public-product-quick-view__body">
          {state.loading && <QuickViewStatus>{t("quickView.loading")}</QuickViewStatus>}
          {state.error && (
            <QuickViewStatus error>
              <span>{t("quickView.loadError")}</span>
              <button type="button" onClick={retry}>
                {t("products.retry")}
              </button>
            </QuickViewStatus>
          )}
          {state.product && (
            <LazyViewerBoundary fallback={<QuickViewLoadError />}>
              <Suspense fallback={<QuickViewStatus>{t("viewerGate.loadingProduct")}</QuickViewStatus>}>
                <ProductViewerExperience
                  key={`${productId}-${retryNonce}`}
                  mode="quick-view-full"
                  modelErrorActionLabel={t("products.retry")}
                  onModelErrorAction={retry}
                  sourceConfig={withModelRetryParam(state.product, retryNonce)}
                />
              </Suspense>
            </LazyViewerBoundary>
          )}
        </div>
        {state.product && <QuickViewDemoDetails product={state.product} />}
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
      <p className="public-product-quick-view__details-disclaimer" role="note">
        {t("quickView.demo.disclaimer")}
      </p>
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
          <strong className="public-products-summary__count">
            <span>{total}</span>
            <span>{t("landing.productsSummaryCountSuffix")}</span>
          </strong>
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
  const { t, i18n } = useTranslation("public");
  const detailTo = `/products/${encodeURIComponent(product.id)}`;
  const primaryTo = quickView ? getProductQuickViewUrl(product.id, searchParams) : detailTo;
  const quickViewState = quickView
    ? {
      quickView: {
        catalogUrl: getCatalogUrlWithoutPreview(searchParams),
        product: createQuickViewHistoryProduct(product),
        productId: product.id,
        productName: product.name,
      },
    }
    : undefined;
  const catalog = product.catalogMetadata;

  return (
    <article className="public-products-card public-catalog-card">
      <Link
        aria-label={quickView ? t("quickView.ariaLabel", { name: product.name }) : product.name}
        className="public-products-card__link"
        to={primaryTo} state={quickViewState}
      >
        <span className="public-products-card__media" aria-hidden="true">
          <PublicCardVisual url={product.thumbnailUrl} visual={product.visual} Fallback={Box} />
        </span>
      </Link>
      <div className="public-products-card__body">
        <Link className="public-products-card__content-link" to={primaryTo} state={quickViewState}>
          {catalog?.category ? <span className="public-products-card__eyebrow">{catalog.category}</span> : null}
          <h2>{product.name}</h2>
          <p>{product.description || t("products.fallbackDescription")}</p>
          {catalog ? (
            <dl className="public-products-card__metadata">
              {catalog.material ? <div><dt>{t("products.materialLabel")}</dt><dd>{catalog.material}</dd></div> : null}
              {catalog.variantCount != null ? <div><dt>{t("products.variantsLabel")}</dt><dd>{t("products.variantsCount", { count: catalog.variantCount })}</dd></div> : null}
              {catalog.updatedAt ? <div><dt>{t("products.updatedLabel")}</dt><dd>{formatCatalogDate(catalog.updatedAt, i18n.language)}</dd></div> : null}
            </dl>
          ) : null}
          <div className="public-products-card__catalog-traits" aria-label={t("products.catalogProfileLabel")}>
            <span className="public-products-card__trait"><Box aria-hidden="true" />{t("products.catalog3dReady")}</span>
            <span className="public-products-card__trait"><MapPinned aria-hidden="true" />{t("products.catalogUseCase")}</span>
            <span className="public-products-card__swatches" aria-label={t("products.catalogMaterialPreview")} role="img">
              <i aria-hidden="true" />
              <i aria-hidden="true" />
              <i aria-hidden="true" />
            </span>
          </div>
        </Link>
        {/* The primary links open Quick View; this sibling link always goes to
            the full detail page, so the two destinations stay valid HTML. */}
        <div className="public-products-card__footer">
          <div className="public-products-card__demo-indicators" aria-label={t("products.catalogIndicatorsLabel")}>
            {quickView ? (
              <Link
                aria-label={t("quickView.ariaLabel", { name: product.name })}
                className="public-products-card__preview-link"
              title={t("quickView.ariaLabel", { name: product.name })}
              to={primaryTo} state={quickViewState}
            >
                <MousePointerClick aria-hidden="true" />
              </Link>
            ) : null}
            <span aria-label={t("products.catalogViews", { count: formatCatalogMetric(catalog?.views, i18n.language) })} role="img" title={t("products.catalogViews", { count: formatCatalogMetric(catalog?.views, i18n.language) })}>
              <Eye aria-hidden="true" />
              <small>{formatCatalogMetric(catalog?.views, i18n.language)}</small>
            </span>
            <span aria-label={t("products.catalogSaves", { count: formatCatalogMetric(catalog?.saves, i18n.language) })} role="img" title={t("products.catalogSaves", { count: formatCatalogMetric(catalog?.saves, i18n.language) })}>
              <Bookmark aria-hidden="true" />
              <small>{formatCatalogMetric(catalog?.saves, i18n.language)}</small>
            </span>
            <span aria-label={t("products.catalogTrending", { count: formatCatalogMetric(catalog?.popularity, i18n.language) })} role="img" title={t("products.catalogTrending", { count: formatCatalogMetric(catalog?.popularity, i18n.language) })}>
              <Flame aria-hidden="true" />
              <small>{formatCatalogMetric(catalog?.popularity, i18n.language)}</small>
            </span>
          </div>
          <Link className="public-products-card__detail-link" to={detailTo}>
            {t("landing.productDetailCta")} <ArrowRight aria-hidden="true" />
          </Link>
        </div>
      </div>
    </article>
  );
}

function ShowroomCardGallery({ gallery }) {
  const [failedImageIds, setFailedImageIds] = useState([]);

  const visibleImages = (gallery ?? []).slice(0, 2).filter((image) => image?.url && !failedImageIds.includes(image.id));
  if (visibleImages.length === 0) return null;

  return (
    <span className="public-showrooms-card__gallery" aria-hidden="true">
      {visibleImages.map((image) => (
        <img
          key={image.id}
          src={image.url}
          alt=""
          decoding="async"
          loading="lazy"
          onError={() => setFailedImageIds((current) => current.includes(image.id) ? current : [...current, image.id])}
        />
      ))}
    </span>
  );
}

function ShowroomGridSkeleton() {
  const { t } = useTranslation("public");
  return (
    <div className="public-showrooms-grid public-catalog-layout" aria-busy="true" aria-label={t("showrooms.loadingSkeletonAriaLabel")}>
      {Array.from({ length: 3 }).map((_, index) => (
        <article key={index} className="public-showrooms-card public-showrooms-card--skeleton" aria-hidden="true">
          <span className="public-showrooms-card__media skeleton" />
          <div className="public-showrooms-card__body">
            <span className="skeleton public-showrooms-card__skeleton-meta" />
            <span className="skeleton public-showrooms-card__skeleton-title" />
            <span className="skeleton public-showrooms-card__skeleton-copy" />
          </div>
        </article>
      ))}
    </div>
  );
}

function ShowroomsLoadError({ onRetry }) {
  const { t } = useTranslation("public");
  return (
    <PublicStatus error>
      <div className="public-status__content">
        <span>{t("showrooms.loadError")}</span>
        <button className="public-status__action" onClick={onRetry} type="button">{t("showrooms.retry")}</button>
      </div>
    </PublicStatus>
  );
}

function ShowroomsEmptyState({ filtered, onClearFilters }) {
  const { t } = useTranslation("public");
  if (!filtered) return <PublicStatus>{t("showrooms.emptyDefault")}</PublicStatus>;
  return (
    <PublicStatus>
      <div className="public-status__content">
        <span>{t("showrooms.emptyFiltered")}</span>
        <button className="public-status__action" onClick={onClearFilters} type="button">{t("showrooms.clearFilters")}</button>
      </div>
    </PublicStatus>
  );
}

function formatCatalogMetric(value, locale) {
  return new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(value ?? 0);
}

function formatCatalogDate(value, locale) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

function PublicCardVisual({ url, visual, Fallback }) {
  const { t } = useTranslation("public");
  const [imageFailed, setImageFailed] = useState(false);
  if (!url || imageFailed) {
    return (
      <span className="public-card-visual-fallback" aria-hidden="true">
        <Fallback />
        <span>{t("visual.thumbnailUnavailable")}</span>
      </span>
    );
  }
  return (
    <>
      <img src={url} alt="" decoding="async" loading="lazy" onError={() => setImageFailed(true)} />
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
      .then(async (catalog) => {
        const notes = import.meta.env.DEV && import.meta.env.VITE_E2E !== "true"
          ? (await import("../release-notes/developmentReleaseNote.js")).withDevelopmentReleaseNote(catalog.data)
          : catalog.data;
        if (!controller.signal.aborted) setState({ notes, loading: false });
      })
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

function getCatalogUrlWithoutPreview(searchParams) {
  const next = new URLSearchParams(searchParams);
  next.delete("preview");
  const query = next.toString();
  return `/products${query ? `?${query}` : ""}`;
}


function getQuickViewHistoryProduct(locationState, productId, catalogUrl) {
  const quickView = locationState?.quickView;
  const product = quickView?.product;
  if (
    !productId
    || quickView?.productId !== productId
    || quickView?.catalogUrl !== catalogUrl
    || product?.id !== productId
    || typeof product.name !== "string"
  ) return null;
  return product;
}


function createQuickViewHistoryProduct(product) {
  return {
    id: product.id,
    name: product.name,
    description: typeof product.description === "string" ? product.description : "",
    thumbnailUrl: typeof product.thumbnailUrl === "string" ? product.thumbnailUrl : null,
  };
}


function withModelRetryParam(productConfig, retryNonce) {
  if (!retryNonce || !productConfig?.modelUrl) return productConfig;
  return {
    ...productConfig,
    modelUrl: appendUrlParam(productConfig.modelUrl, "modelRetry", String(retryNonce)),
  };
}


function appendUrlParam(value, key, paramValue) {
  try {
    const url = new URL(value);
    url.searchParams.set(key, paramValue);
    return url.toString();
  } catch {
    const separator = value.includes("?") ? "&" : "?";
    return `${value}${separator}${encodeURIComponent(key)}=${encodeURIComponent(paramValue)}`;
  }
}
