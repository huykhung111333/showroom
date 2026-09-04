import { useMemo } from "react";
import { useTranslation } from "react-i18next";

function resolveProductLink(placement) {
  return placement?.linkedProduct?.id ?? placement?.linkedProductId ?? null;
}

export function ShowroomViewerFallback({ diagnostic, onRetry, placements, reason, showroom, slugOrId }) {
  const { t } = useTranslation("viewer");
  const products = useMemo(() => placements.flatMap((placement) => {
    const id = resolveProductLink(placement);
    if (!id) return [];
    return [{
      id: placement.id,
      name: placement.instanceLabel || placement.linkedProduct?.name || t("showroomViewer.unnamedProduct"),
      productId: id,
    }];
  }), [placements, t]);
  const messageKey = reason === "webgl_context_lost"
    ? "showroomViewer.liteContextLost"
    : reason === "renderer_failed"
      ? "showroomViewer.liteRendererFailed"
      : "showroomViewer.liteWebglUnavailable";

  return (
    <main
      aria-labelledby="v2-viewer-fallback-title"
      className="v2-viewer-fallback"
      data-renderer-failure={diagnostic?.code ?? undefined}
      data-viewer-fallback-reason={reason}
    >
      <section className="v2-viewer-fallback-card">
        <p className="v2-viewer-fallback-eyebrow">{showroom?.name}</p>
        <h1 id="v2-viewer-fallback-title">{t("showroomViewer.liteTitle")}</h1>
        <p>{t(messageKey)}</p>
        <button className="v2-viewer-fallback-retry" onClick={onRetry} type="button">
          {t("showroomViewer.retryPreparation")}
        </button>
        <a className="v2-viewer-fallback-back" href={`/showrooms/${encodeURIComponent(slugOrId)}`}>
          {t("showroomViewer.backToShowrooms")}
        </a>
      </section>
      {products.length > 0 && (
        <section aria-labelledby="v2-viewer-fallback-products" className="v2-viewer-fallback-products">
          <h2 id="v2-viewer-fallback-products">{t("showroomViewer.liteProductsTitle")}</h2>
          <p>{t("showroomViewer.liteProductsDescription")}</p>
          <ul>
            {products.map((product) => (
              <li key={product.id}>
                <a href={`/products/${encodeURIComponent(product.productId)}`}>{product.name}</a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
