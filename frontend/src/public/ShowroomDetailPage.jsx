import { useEffect, useState } from "react";
import { ArrowRight, MapPinned, Package } from "lucide-react";
import { Link, useParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Badge } from "../components/ui/Badge";
import { Breadcrumbs } from "./components/Breadcrumbs";
import { PublicStatus } from "./components/PublicStatus";
import { FavoriteAction } from "./components/FavoriteAction.jsx";
import { CommunityPanel } from "./components/CommunityPanel.jsx";
import { fetchPublishedShowroom } from "./publicApi";
import { PUBLIC_DOCUMENT_TITLE_KEYS } from "./publicDocumentTitles.js";
import { useDocumentMeta } from "./useDocumentMeta.js";

// Route element stays a thin wrapper so `key={id}` forces a full remount on
// showroom-id change, same convention as ProductDetailPage/ProductViewerRoute.
export function ShowroomDetailPage() {
  const { id } = useParams();
  return <ShowroomDetailPageContent key={id} showroomId={id} />;
}

function ShowroomDetailPageContent({ showroomId }) {
  const { t } = useTranslation("public");
  const [state, setState] = useState({ showroom: null, loading: true, error: null });
  const pageTitle = state.loading
    ? t(`documentTitles.${PUBLIC_DOCUMENT_TITLE_KEYS.showroom}`)
    : state.error || !state.showroom
      ? t(`documentTitles.${PUBLIC_DOCUMENT_TITLE_KEYS.showroomNotFound}`)
      : state.showroom.name;
  useDocumentMeta({
    title: pageTitle,
    description: state.showroom?.description || t("showrooms.description"),
    path: `/showrooms/${encodeURIComponent(showroomId)}`,
    image: state.showroom?.thumbnailUrl || undefined,
  });

  useEffect(() => {
    const controller = new AbortController();
    fetchPublishedShowroom(showroomId, null, { signal: controller.signal })
      .then((showroom) => setState({ showroom, loading: false, error: null }))
      .catch((error) => {
        if (error.name !== "AbortError") setState({ showroom: null, loading: false, error });
      });
    return () => controller.abort();
  }, [showroomId]);

  if (state.loading) {
    return (
      <section className="public-section public-page-intro sd-page">
        <PublicStatus>{t("showroomDetail.loading")}</PublicStatus>
      </section>
    );
  }

  if (state.error || !state.showroom) {
    return (
      <section className="public-section public-page-intro sd-page">
        <PublicStatus error>{t("showroomDetail.notAvailable")}</PublicStatus>
      </section>
    );
  }

  const { showroom } = state;
  const placements = showroom.placements ?? [];
  const gallery = Array.isArray(showroom.gallery) ? showroom.gallery.filter((item) => item?.url) : [];
  const linkedPlacements = placements.filter((placement) => placement.linkedProduct);
  const enterHref = `/showrooms/${encodeURIComponent(showroom.slug || showroom.id)}/enter`;
  const spaceTypeClass = String(showroom.spaceType ?? "default").toLowerCase().replaceAll("_", "-");

  return (
    <section className="public-section public-page-intro sd-page">
      <Breadcrumbs
        items={[
          { label: t("nav.home"), href: "/" },
          { label: t("nav.showrooms"), href: "/showrooms" },
          { label: showroom.name },
        ]}
      />
      <div className="sd-layout">
        <div className={`sd-hero sd-hero--${spaceTypeClass}`} aria-hidden="true">
          {showroom.thumbnailUrl ? (
            <img src={showroom.thumbnailUrl} alt="" />
          ) : (
            <MapPinned />
          )}
        </div>
        <div className="sd-info">
          <Badge className="public-content-badge" variant="info">{t("showroomDetail.badge")}</Badge>
          <h1>{showroom.name}</h1>
          <p>{showroom.description || t("showroomDetail.fallbackDescription", { count: placements.length })}</p>
          <FavoriteAction targetType="SHOWROOM" targetId={showroom.id} t={t} />
          <dl className="sd-meta">
            <div>
              <dt>{t("showroomDetail.spaceTypeLabel")}</dt>
              <dd>{t(`showroom.spaceType.${showroom.spaceType}`, { defaultValue: showroom.spaceType })}</dd>
            </div>
            <div>
              <dt>{t("showroomDetail.placementsLabel")}</dt>
              <dd>{placements.length}</dd>
            </div>
            <div>
              <dt>{t("showroomDetail.linkedProductsLabel")}</dt>
              <dd>{linkedPlacements.length}</dd>
            </div>
          </dl>
          <Link className="sd-cta" to={enterHref}>
            {t("showrooms.enterShowroom")}
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>
        <div className="sd-products">
          <h2>{t("showroomDetail.productsHeading")}</h2>
          {linkedPlacements.length === 0 ? (
            <p className="sd-products-empty">{t("showroomDetail.noLinkedProducts")}</p>
          ) : (
            <ul className="sd-product-list">
              {linkedPlacements.map((placement) => (
                <li key={placement.id}>
                  <Link className="sd-product-link" to={`/products/${encodeURIComponent(placement.linkedProduct.id)}`}>
                    <span className="sd-product-icon" aria-hidden="true"><Package size={14} /></span>
                    <span>{placement.instanceLabel || placement.linkedProduct.name}</span>
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        {gallery.length > 0 && (
          <div className="sd-gallery" aria-labelledby="sd-gallery-heading">
            <h2 id="sd-gallery-heading">{t("showroomDetail.galleryHeading")}</h2>
            <div className="sd-gallery-grid">
              {gallery.map((item, index) => (
                <figure key={item.id || item.assetId || item.url || index} className="sd-gallery-card">
                  <img
                    src={item.url}
                    alt={item.altText || item.title || showroom.name}
                    loading="lazy"
                  />
                  {(item.title || item.description) && (
                    <figcaption>
                      {item.title && <strong>{item.title}</strong>}
                      {item.description && <span>{item.description}</span>}
                    </figcaption>
                  )}
                </figure>
              ))}
            </div>
          </div>
        )}
        <CommunityPanel kind="comments" targetId={showroom.id} />
      </div>
    </section>
  );
}
