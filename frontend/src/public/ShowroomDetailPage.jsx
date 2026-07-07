import { useEffect, useState } from "react";
import { ArrowRight, Package } from "lucide-react";
import { Link, useParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Badge } from "../components/ui/Badge";
import { Breadcrumbs } from "./components/Breadcrumbs";
import { PublicStatus } from "./components/PublicStatus";
import { fetchPublishedShowroom } from "./publicApi";

// Route element stays a thin wrapper so `key={id}` forces a full remount on
// showroom-id change, same convention as ProductDetailPage/ProductViewerRoute.
export function ShowroomDetailPage() {
  const { id } = useParams();
  return <ShowroomDetailPageContent key={id} showroomId={id} />;
}

function ShowroomDetailPageContent({ showroomId }) {
  const { t } = useTranslation("public");
  const [state, setState] = useState({ showroom: null, loading: true, error: null });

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
  const linkedPlacements = placements.filter((placement) => placement.linkedProduct);
  const enterHref = `/showrooms/${encodeURIComponent(showroom.slug || showroom.id)}/enter`;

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
        <div className="sd-info">
          <Badge className="public-content-badge" variant="info">{t("showroomDetail.badge")}</Badge>
          <h1>{showroom.name}</h1>
          <p>{showroom.description || t("showroomDetail.fallbackDescription", { count: placements.length })}</p>
          <dl className="sd-meta">
            <div>
              <dt>{t("showroomDetail.spaceTypeLabel")}</dt>
              <dd>{t(`showroom.spaceType.${showroom.spaceType}`, { defaultValue: showroom.spaceType })}</dd>
            </div>
            <div>
              <dt>{t("nav.products")}</dt>
              <dd>{placements.length}</dd>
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
      </div>
    </section>
  );
}
