export function ProductGalleryCarousel({ index, items, onIndex }) {
  const safeIndex = Math.max(0, Math.min(index, items.length - 1));
  const active = items[safeIndex] ?? items[0];
  if (!active) return null;
  const imageUrl = active.url ?? active.thumbnailUrl;
  const previousIndex = safeIndex === 0 ? items.length - 1 : safeIndex - 1;
  const nextIndex = safeIndex === items.length - 1 ? 0 : safeIndex + 1;

  return (
    <section className="pv-gallery pv-gallery--carousel" aria-label="Product gallery">
      <div className="pv-gallery-header">
        <h2>Product image</h2>
        {items.length > 1 && <span>{safeIndex + 1} / {items.length}</span>}
      </div>
      <div className="pv-gallery-media">
        <div className="pv-gallery-frame" key={`frame-${active.id ?? imageUrl ?? safeIndex}`}>
          {imageUrl ? (
            <img alt={active.altText || active.title || ""} src={imageUrl} />
          ) : (
            <div className="pv-gallery-empty">No image URL</div>
          )}
        </div>
        {items.length > 1 && (
          <div className="pv-gallery-strip">
            <button
              aria-label="Previous gallery image"
              className="pv-gallery-nav"
              onClick={() => onIndex(previousIndex)}
              type="button"
            >
              &lt;
            </button>
            <div className="pv-gallery-thumbnails" role="tablist" aria-label="Gallery images">
              {items.map((item, itemIndex) => (
                <button
                  aria-label={`Show image ${itemIndex + 1}`}
                  aria-selected={itemIndex === safeIndex}
                  className={itemIndex === safeIndex ? "is-active" : ""}
                  key={item.id ?? item.url ?? itemIndex}
                  onClick={() => onIndex(itemIndex)}
                  role="tab"
                  type="button"
                >
                  {item.url || item.thumbnailUrl ? (
                    <img alt="" src={item.thumbnailUrl ?? item.url} />
                  ) : (
                    <span>{itemIndex + 1}</span>
                  )}
                </button>
              ))}
            </div>
            <button
              aria-label="Next gallery image"
              className="pv-gallery-nav"
              onClick={() => onIndex(nextIndex)}
              type="button"
            >
              &gt;
            </button>
          </div>
        )}
      </div>
      <div className="pv-gallery-caption" aria-hidden={!active.title && !active.description}>
        <strong className={active.title ? "" : "is-empty"}>{active.title || "Gallery image"}</strong>
        <span className={active.description ? "" : "is-empty"}>{active.description || "No image description"}</span>
      </div>
    </section>
  );
}
