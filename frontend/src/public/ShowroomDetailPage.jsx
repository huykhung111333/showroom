import { useEffect, useState } from "react";
import { ArrowRight, Package } from "lucide-react";
import { Link, useParams } from "react-router";
import { Badge } from "../components/ui/Badge";
import { Breadcrumbs } from "./components/Breadcrumbs";
import { PublicStatus } from "./components/PublicStatus";
import { fetchPublishedShowroom } from "./publicApi";

const SPACE_TYPE_LABELS = {
  INFINITE_STUDIO: "Infinite Studio",
  BOUNDED_ROOM: "Bounded Room",
  TEMPLATE: "Template",
};

// Route element stays a thin wrapper so `key={id}` forces a full remount on
// showroom-id change, same convention as ProductDetailPage/ProductViewerRoute.
export function ShowroomDetailPage() {
  const { id } = useParams();
  return <ShowroomDetailPageContent key={id} showroomId={id} />;
}

function ShowroomDetailPageContent({ showroomId }) {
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
        <PublicStatus>Loading showroom...</PublicStatus>
      </section>
    );
  }

  if (state.error || !state.showroom) {
    return (
      <section className="public-section public-page-intro sd-page">
        <PublicStatus error>This showroom is not available.</PublicStatus>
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
          { label: "Home", href: "/" },
          { label: "Showrooms", href: "/showrooms" },
          { label: showroom.name },
        ]}
      />
      <div className="sd-layout">
        <div className="sd-info">
          <Badge className="public-content-badge" variant="info">Published space</Badge>
          <h1>{showroom.name}</h1>
          <p>{showroom.description || `${placements.length} products to explore`}</p>
          <dl className="sd-meta">
            <div>
              <dt>Space type</dt>
              <dd>{SPACE_TYPE_LABELS[showroom.spaceType] ?? showroom.spaceType}</dd>
            </div>
            <div>
              <dt>Products</dt>
              <dd>{placements.length}</dd>
            </div>
          </dl>
          <Link className="sd-cta" to={enterHref}>
            Vào showroom
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>
        <div className="sd-products">
          <h2>Products in this showroom</h2>
          {linkedPlacements.length === 0 ? (
            <p className="sd-products-empty">No linked products yet.</p>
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
