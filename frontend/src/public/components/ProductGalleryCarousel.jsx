export function ProductGalleryCarousel({ index, items, onIndex }) {
  const active = items[index] ?? items[0];
  if (!active) return null;
  const imageUrl = active.url ?? active.thumbnailUrl;

  return (
    <section className="pv-gallery pv-gallery--carousel" aria-label="Product gallery">
      <div className="pv-gallery-header">
        <h2>Product image</h2>
        {items.length > 1 && <span>{index + 1} / {items.length}</span>}
      </div>
      <div className="pv-gallery-frame">
        {imageUrl ? (
          <img alt={active.altText || active.title || ""} src={imageUrl} />
        ) : (
          <div className="pv-gallery-empty">No image URL</div>
        )}
      </div>
      <div className="pv-gallery-caption" aria-hidden={!active.title && !active.description}>
        <strong className={active.title ? "" : "is-empty"}>{active.title || "Gallery image"}</strong>
        <span className={active.description ? "" : "is-empty"}>{active.description || "No image description"}</span>
      </div>
      {items.length > 1 && (
        <div className="pv-gallery-thumbnails" role="tablist" aria-label="Gallery images">
          {items.map((item, itemIndex) => (
            <button
              aria-label={`Show image ${itemIndex + 1}`}
              aria-selected={itemIndex === index}
              className={itemIndex === index ? "is-active" : ""}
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
      )}
    </section>
  );
}
