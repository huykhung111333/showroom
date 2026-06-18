import { useEffect, useState } from "react";
import { ArrowRight, Building2 } from "lucide-react";
import { Badge } from "../components/ui/Badge";
import { fetchPublishedShowrooms } from "../api/showroomsV2Api";

function handleNav(event) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  window.history.pushState(null, "", event.currentTarget.href);
  window.dispatchEvent(new Event("app:navigate"));
}

export function ShowroomsListPage() {
  const state = usePublishedShowrooms();

  return (
    <section className="public-section public-page-intro">
      <div className="public-section-heading">
        <Badge className="public-content-badge" variant="info">Published showrooms</Badge>
        <h1>Showrooms</h1>
        <p>Walk through multi-product 3D spaces in first-person.</p>
      </div>

      <ShowroomCatalog state={state} />
    </section>
  );
}

export function ShowroomCatalog({ state, limit }) {
  if (state.loading) {
    return <ShowroomListSkeleton />;
  }

  if (state.error) {
    return (
      <p className="public-status public-status-error">Unable to load showrooms. Please try again shortly.</p>
    );
  }

  const showrooms = limit ? state.showrooms.slice(0, limit) : state.showrooms;

  if (showrooms.length === 0) {
    return <p className="public-status">No showrooms are currently available.</p>;
  }

  return (
    <div className="public-catalog-list">
      {showrooms.map((showroom, i) => (
        <article className="public-catalog-card" key={showroom.id}>
          <a
            className="public-catalog-link"
            href={`/showrooms/${encodeURIComponent(showroom.id)}`}
            onClick={handleNav}
          >
            <span className="public-catalog-thumb public-catalog-thumb--wide" aria-hidden="true">
              {showroom.thumbnailUrl ? (
                <img src={showroom.thumbnailUrl} alt="" loading="lazy" />
              ) : (
                <Building2 />
              )}
            </span>
            <div className="public-catalog-main">
              <div className="public-catalog-meta">
                <span>{String(i + 1).padStart(2, "0")}</span>
                <Badge className="public-content-badge" size="sm" variant="info">
                  {showroom.status ?? "Published"}
                </Badge>
                <span>{formatProductCount(showroom)}</span>
                {showroom.spaceType && <span>{formatSpaceType(showroom.spaceType)}</span>}
              </div>
              <h2>{showroom.name}</h2>
              <p>{showroom.description ?? "Enter this showroom to explore its published product layout."}</p>
            </div>
            <span className="public-catalog-action">
              View showroom <ArrowRight aria-hidden="true" />
            </span>
          </a>
        </article>
      ))}
    </div>
  );
}

function ShowroomListSkeleton() {
  return (
    <div className="public-catalog-list" aria-busy="true" aria-label="Loading showrooms">
      {Array.from({ length: 4 }).map((_, i) => (
        <article key={i} className="public-catalog-card" aria-hidden="true">
          <span className="public-catalog-thumb public-catalog-thumb--wide skeleton" />
          <div className="public-catalog-main">
            <div className="public-catalog-meta">
              <span className="skeleton" style={{ width: "2.4rem", height: "0.8rem" }} />
              <span className="skeleton" style={{ width: "5rem", height: "1.1rem", borderRadius: "999px" }} />
              <span className="skeleton" style={{ width: "6rem", height: "0.8rem" }} />
            </div>
            <span className="skeleton" style={{ width: "52%", height: "1.6rem" }} />
            <span className="skeleton" style={{ width: "88%", height: "0.85rem" }} />
            <span className="skeleton" style={{ width: "58%", height: "0.85rem" }} />
          </div>
          <span className="public-catalog-action skeleton" />
        </article>
      ))}
    </div>
  );
}

function formatProductCount(showroom) {
  const count = showroom._count?.products ?? showroom.products?.length ?? 0;
  return `${count} ${count === 1 ? "product" : "products"}`;
}

function formatSpaceType(value) {
  return String(value).toLowerCase().replace(/_/g, " ");
}

function usePublishedShowrooms() {
  const [state, setState] = useState({ showrooms: [], loading: true, error: null });

  useEffect(() => {
    const controller = new AbortController();
    fetchPublishedShowrooms({ signal: controller.signal })
      .then((data) => setState({ showrooms: Array.isArray(data) ? data : (data.data ?? []), loading: false, error: null }))
      .catch((err) => { if (err.name !== "AbortError") setState({ showrooms: [], loading: false, error: err }); });
    return () => controller.abort();
  }, []);

  return state;
}
