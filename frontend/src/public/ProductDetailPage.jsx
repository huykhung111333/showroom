import { useEffect, useState } from "react";
import { Box, ArrowRight } from "lucide-react";
import { Link, useParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Badge } from "../components/ui/Badge";
import { Breadcrumbs } from "./components/Breadcrumbs";
import { ProductGalleryCarousel } from "./components/ProductGalleryCarousel";
import { PublicStatus } from "./components/PublicStatus";
import { FavoriteAction } from "./components/FavoriteAction.jsx";
import { CommunityPanel } from "./components/CommunityPanel.jsx";
import { fetchPublishedProduct } from "./publicApi";
import { PUBLIC_DOCUMENT_TITLE_KEYS } from "./publicDocumentTitles.js";
import { useDocumentMeta } from "./useDocumentMeta.js";

// Route element stays a thin wrapper so the `key={id}` forces a full remount
// of the content below on every product-id change, same convention as
// ProductViewerRoute/PublicProductViewerPage in PublicWebsite.jsx - avoids
// resetting fetch state synchronously inside the effect.
export function ProductDetailPage() {
  const { id } = useParams();
  return <ProductDetailPageContent key={id} productId={id} />;
}

function ProductDetailPageContent({ productId }) {
  const { t } = useTranslation("public");
  const [state, setState] = useState({ product: null, loading: true, error: null });
  const [galleryIndex, setGalleryIndex] = useState(0);
  const pageTitle = state.loading
    ? t(`documentTitles.${PUBLIC_DOCUMENT_TITLE_KEYS.product}`)
    : state.error || !state.product
      ? t(`documentTitles.${PUBLIC_DOCUMENT_TITLE_KEYS.productNotFound}`)
      : state.product.name;
  useDocumentMeta({
    title: pageTitle,
    description: state.product?.description || t("productDetail.fallbackDescription"),
    path: `/products/${encodeURIComponent(productId)}`,
    image: state.product?.thumbnailUrl || undefined,
  });

  useEffect(() => {
    const controller = new AbortController();
    fetchPublishedProduct(productId, { signal: controller.signal })
      .then((product) => setState({ product, loading: false, error: null }))
      .catch((error) => {
        if (error.name !== "AbortError") setState({ product: null, loading: false, error });
      });
    return () => controller.abort();
  }, [productId]);

  if (state.loading) {
    return (
      <section className="public-section public-page-intro pd-page">
        <PublicStatus>{t("viewerGate.loadingProduct")}</PublicStatus>
      </section>
    );
  }

  if (state.error || !state.product) {
    return (
      <section className="public-section public-page-intro pd-page">
        <PublicStatus error>{t("viewerGate.productNotFound")}</PublicStatus>
      </section>
    );
  }

  const { product } = state;
  const gallery = product.gallery?.length
    ? product.gallery
    : product.thumbnailUrl
      ? [{ id: "thumbnail", url: product.thumbnailUrl, altText: product.name }]
      : [];

  return (
    <section className="public-section public-page-intro pd-page">
      <Breadcrumbs
        items={[
          { label: t("nav.home"), href: "/" },
          { label: t("nav.products"), href: "/products" },
          { label: product.name },
        ]}
      />
      <div className="pd-layout">
        <div className="pd-media">
          {gallery.length > 0 ? (
            <ProductGalleryCarousel
              index={Math.min(galleryIndex, gallery.length - 1)}
              items={gallery}
              onIndex={setGalleryIndex}
            />
          ) : (
            <div className="pd-media-placeholder" aria-hidden="true">
              <Box />
            </div>
          )}
        </div>
        <div className="pd-info">
          <Badge className="public-content-badge" variant="info">{t("productDetail.badge")}</Badge>
          <h1>{product.name}</h1>
          <p>{product.description || t("productDetail.fallbackDescription")}</p>
          <FavoriteAction targetType="PRODUCT" targetId={product.id} t={t} />
          <Link className="pd-cta" to={`/products/${encodeURIComponent(product.id)}/view`}>
            {t("productDetail.viewIn3D")}
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>
      </div>
      <CommunityPanel kind="reviews" targetId={product.id} />
    </section>
  );
}
