import { useEffect, useState } from "react";
import { ArrowRight, Box } from "lucide-react";
import { fetchPublishedShowrooms } from "../api/showroomsV2Api";

function handleNav(event) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  window.history.pushState(null, "", event.currentTarget.href);
  window.dispatchEvent(new Event("app:navigate"));
}

export function ShowroomsListPage() {
  const [state, setState] = useState({ showrooms: [], loading: true, error: null });

  useEffect(() => {
    const controller = new AbortController();
    fetchPublishedShowrooms({ signal: controller.signal })
      .then((data) => setState({ showrooms: Array.isArray(data) ? data : (data.data ?? []), loading: false, error: null }))
      .catch((err) => { if (err.name !== "AbortError") setState({ showrooms: [], loading: false, error: err }); });
    return () => controller.abort();
  }, []);

  return (
    <section className="public-section public-page-intro">
      <div className="public-section-heading">
        <h1>Showrooms</h1>
        <p>Walk through multi-product 3D spaces in first-person.</p>
      </div>

      {state.loading && <p className="public-status">Loading showrooms…</p>}
      {state.error && (
        <p className="public-status public-status-error">Unable to load showrooms. Please try again shortly.</p>
      )}

      {!state.loading && !state.error && state.showrooms.length === 0 && (
        <p className="public-status">No showrooms are currently available.</p>
      )}

      {!state.loading && !state.error && state.showrooms.length > 0 && (
        <div className="product-grid">
          {state.showrooms.map((showroom, i) => (
            <article className="product-card" key={showroom.id}>
              <a
                className="product-card-link"
                href={`/showrooms/${encodeURIComponent(showroom.id)}`}
                onClick={handleNav}
              >
                <div className="product-card-topline">
                  <span className="product-card-number">{String(i + 1).padStart(2, "0")}</span>
                </div>
                {showroom.thumbnailUrl ? (
                  <img
                    className="product-card-thumbnail"
                    src={showroom.thumbnailUrl}
                    alt=""
                    loading="lazy"
                  />
                ) : (
                  <span className="product-card-visual" aria-hidden="true"><Box /></span>
                )}
                <div>
                  <h2>{showroom.name}</h2>
                  {showroom.description && <p>{showroom.description}</p>}
                </div>
                <span className="product-card-action">
                  Enter showroom <ArrowRight aria-hidden="true" />
                </span>
              </a>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
