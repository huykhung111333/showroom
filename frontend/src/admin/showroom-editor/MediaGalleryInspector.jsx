import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, Camera, Eye, Image, ImagePlus, Pencil, Search, Star, Trash2, X } from "lucide-react";
import { Modal } from "../AdminCommon";
import { AssetPreviewThumb, ImageLightbox, ShowroomAssetUpload } from "./MediaAssetWidgets";
import { PanelMeta, PanelNotice } from "./InspectorFields";
import { displayGalleryTitle, normalizeGallery, prettyAssetTitle } from "../../stores/mediaGallery.js";
import { upsertAsset } from "../showroomEditorHelpers";

/**
 * X3 (MAINT-001): the right inspector's gallery tab (ordered gallery list,
 * image library picker, per-item edit modal), extracted verbatim out of
 * ShowroomEditorPage.jsx — no behavior change, just moved. See
 * tasks/plan.md Phase 6 for the full X3 sequencing notes.
 */
export function MediaGalleryInspector({
  adminApiKey,
  assets,
  gallery,
  thumbnailAssetId,
  selectedAssetId,
  onAddGalleryImage,
  onAssetsChange,
  onCaptureGalleryImage,
  onRemoveGalleryImage,
  onReorderGalleryImage,
  onSelectMediaAsset,
  onSetDefaultGalleryImage,
  onSetThumbnailAsset,
  onUpdateGalleryImage,
}) {
  const { t } = useTranslation("showroomEditor");
  const galleryItems = useMemo(() => normalizeGallery(gallery), [gallery]);
  const itemRefs = useRef(new Map());
  const [editingItemId, setEditingItemId] = useState(null);
  const [lightboxSrc, setLightboxSrc] = useState(null);
  const editingItem = galleryItems.find((item) => item.id === editingItemId) ?? null;
  const imageAssets = useMemo(
    () => assets.filter((asset) => asset.kind === "IMAGE" && asset.status === "READY"),
    [assets],
  );
  const galleryAssetIds = useMemo(
    () => new Set(galleryItems.map((item) => item.assetId).filter(Boolean)),
    [galleryItems],
  );

  useEffect(() => {
    if (!selectedAssetId) return;
    itemRefs.current.get(selectedAssetId)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedAssetId, galleryItems]);

  return (
    <div className="v2-panel v2-media-editor-scroll">
      <div className="v2-inspector-heading-row">
        <div>
          <h2 className="v2-inspector-title">{t("mediaPanel.galleryTitle")}</h2>
          <div className="v2-inspector-heading-row__meta">
            <PanelMeta label={t("mediaPanel.galleryTitle")} value={t("mediaPanel.galleryCount", { count: galleryItems.length })} />
            <button type="button" className="v2-toolbar-btn" onClick={onCaptureGalleryImage}>
              <Camera size={13} /> {t("mediaPanel.captureImage")}
            </button>
          </div>
        </div>
      </div>
      {galleryItems.length === 0 ? (
        <div className="v2-panel-empty v2-media-gallery-empty">
          <Image size={20} />
          <strong>{t("mediaPanel.emptyGalleryTitle")}</strong>
          <span>{t("mediaPanel.emptyGalleryHint")}</span>
        </div>
      ) : (
        <ol className="v2-media-gallery-list v2-media-gallery-list--compact">
          {galleryItems.map((item, index) => {
            const isThumbnail = item.assetId && item.assetId === thumbnailAssetId;
            const isSelected = item.assetId && item.assetId === selectedAssetId;
            return (
              <li
                key={item.id}
                ref={(el) => {
                  if (!item.assetId) return;
                  if (el) itemRefs.current.set(item.assetId, el);
                  else itemRefs.current.delete(item.assetId);
                }}
                className={`v2-media-gallery-row${isThumbnail ? " is-thumbnail" : ""}${isSelected ? " is-selected" : ""}`}
              >
                <button
                  type="button"
                  className="v2-media-gallery-row__thumb"
                  disabled={!item.url}
                  onClick={() => setLightboxSrc(item.url)}
                  aria-label={t("mediaPanel.viewLarge")}
                >
                  {item.url ? <img src={item.url} alt="" loading="lazy" /> : <Image size={14} />}
                </button>
                <span className="v2-media-gallery-row__title" title={displayGalleryTitle(item)}>
                  {displayGalleryTitle(item)}
                </span>
                {isThumbnail && (
                  <span className="v2-media-gallery-row__badge" aria-label={t("mediaPanel.thumbnailBadge")} title={t("mediaPanel.thumbnailBadge")}>
                    <Star size={10} />
                  </span>
                )}
                <div className="v2-media-gallery-row__actions" aria-label={t("mediaPanel.galleryItemActions")}>
                  <button type="button" className="v2-toolbar-btn" disabled={index === 0} onClick={() => onReorderGalleryImage(index, index - 1)} aria-label={t("mediaPanel.moveUp")} title={t("mediaPanel.moveUp")}>
                    <ArrowUp size={12} />
                  </button>
                  <button type="button" className="v2-toolbar-btn" disabled={index === galleryItems.length - 1} onClick={() => onReorderGalleryImage(index, index + 1)} aria-label={t("mediaPanel.moveDown")} title={t("mediaPanel.moveDown")}>
                    <ArrowDown size={12} />
                  </button>
                  <button type="button" className="v2-toolbar-btn" disabled={!item.assetId || isThumbnail} onClick={() => onSetDefaultGalleryImage(item.id)} aria-label={t("mediaPanel.setThumbnail")} title={t("mediaPanel.setThumbnail")}>
                    <Star size={12} />
                  </button>
                  <button type="button" className="v2-toolbar-btn" onClick={() => setEditingItemId(item.id)} aria-label={t("mediaPanel.editItem")} title={t("mediaPanel.editItem")}>
                    <Pencil size={12} />
                  </button>
                  <button type="button" className="v2-toolbar-btn v2-toolbar-btn--danger" onClick={() => onRemoveGalleryImage(item.id)} aria-label={t("scenePanel.remove")} title={t("scenePanel.remove")}>
                    <Trash2 size={12} />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <MediaLibrarySection
        adminApiKey={adminApiKey}
        assets={imageAssets}
        thumbnailAssetId={thumbnailAssetId}
        galleryAssetIds={galleryAssetIds}
        onAddGalleryImage={onAddGalleryImage}
        onSetThumbnailAsset={onSetThumbnailAsset}
        onAssetsChange={onAssetsChange}
        onSelectMediaAsset={onSelectMediaAsset}
        onPreview={setLightboxSrc}
      />

      {editingItem && (
        <GalleryItemEditModal
          item={editingItem}
          onChange={(patch) => onUpdateGalleryImage(editingItem.id, patch)}
          onClose={() => setEditingItemId(null)}
        />
      )}
      <ImageLightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
    </div>
  );
}

function MediaLibrarySection({
  adminApiKey,
  assets,
  thumbnailAssetId,
  galleryAssetIds,
  onAddGalleryImage,
  onSetThumbnailAsset,
  onAssetsChange,
  onSelectMediaAsset,
  onPreview,
}) {
  const { t } = useTranslation("showroomEditor");
  const [query, setQuery] = useState("");
  const [unusedOnly, setUnusedOnly] = useState(false);
  const normalizedQuery = query.trim().toLowerCase();
  const filteredAssets = useMemo(() => {
    return assets
      // Gallery members stay in the list (they render a "View in gallery"
      // action that re-selects the existing row) so adding an image is not a
      // dead end. A pure thumbnail pick that is NOT also in the gallery is
      // still hidden — it already shows with its own badge in the panel above.
      .filter((asset) => galleryAssetIds.has(asset.id) || asset.id !== thumbnailAssetId)
      .filter((asset) => !unusedOnly || (asset.referencedBy?.length ?? 0) === 0)
      .filter((asset) =>
        `${asset.metadata?.name ?? ""} ${asset.key ?? ""}`.toLowerCase().includes(normalizedQuery),
      );
  }, [assets, normalizedQuery, thumbnailAssetId, galleryAssetIds, unusedOnly]);

  return (
    <section className="v2-media-section">
      <div className="v2-media-section__head">
        <div>
          <strong>{t("mediaPanel.libraryTitle")}</strong>
          <PanelNotice tone="info">{t("mediaPanel.libraryHint")}</PanelNotice>
        </div>
      </div>
      <ShowroomAssetUpload
        adminApiKey={adminApiKey}
        allowedKinds={["IMAGE"]}
        onBusyChange={() => {}}
        onUploaded={(asset) => {
          onAssetsChange((current) => upsertAsset(current, asset));
          onAddGalleryImage(asset);
        }}
      />
      <label className="v2-panel-search">
        <Search size={13} aria-hidden="true" />
        <input
          type="search"
          aria-label={t("mediaPanel.searchImages")}
          placeholder={t("mediaPanel.searchImagesPlaceholder")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <label className="v2-toggle v2-toggle--compact">
        <input type="checkbox" checked={unusedOnly} onChange={(event) => setUnusedOnly(event.target.checked)} />
        <span>{t("mediaPanel.unusedOnly")}</span>
      </label>
      <div className="v2-media-library v2-media-library--compact" role="list" aria-label={t("thumbnailPanel.library")}>
        {filteredAssets.map((asset) => {
          // "used elsewhere" means referenced by some OTHER showroom, product,
          // environment, etc. anywhere in the org (this showroom's own gallery
          // membership is surfaced via the "View in gallery" action instead).
          const usedElsewhere = (asset.referencedBy?.length ?? 0) > 0;
          const inGallery = galleryAssetIds.has(asset.id);
          return (
            <div className="v2-media-library__item" role="listitem" key={asset.id}>
              <button
                type="button"
                className="v2-media-library__thumb"
                disabled={!asset.publicUrl}
                onClick={() => onPreview(asset.publicUrl)}
                aria-label={t("mediaPanel.viewLarge")}
              >
                <AssetPreviewThumb url={asset.publicUrl ?? null} />
              </button>
              <span className="v2-media-library__title" title={asset.metadata?.name || asset.key}>
                {prettyAssetTitle(asset) || asset.id}
              </span>
              <PanelMeta
                className="v2-media-library__status"
                label={t("mediaPanel.usage")}
                value={usedElsewhere ? t("mediaPanel.usedElsewhere") : t("mediaPanel.unused")}
              />
              <div className="v2-media-library__actions">
                {inGallery ? (
                  <button
                    type="button"
                    className="v2-toolbar-btn"
                    title={t("mediaPanel.viewInGallery")}
                    aria-label={t("mediaPanel.viewInGallery")}
                    onClick={() => onSelectMediaAsset(asset.id)}
                  >
                    <Eye size={13} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="v2-toolbar-btn"
                    title={t("mediaPanel.addToGallery")}
                    aria-label={t("mediaPanel.addToGallery")}
                    onClick={() => {
                      onAddGalleryImage(asset);
                      onSelectMediaAsset(asset.id);
                    }}
                  >
                    <ImagePlus size={13} />
                  </button>
                )}
                <button
                  type="button"
                  className="v2-toolbar-btn"
                  title={t("mediaPanel.useAsThumbnail")}
                  aria-label={t("mediaPanel.useAsThumbnail")}
                  onClick={() => onSetThumbnailAsset(asset.id)}
                >
                  <Star size={13} />
                </button>
              </div>
            </div>
          );
        })}
        {assets.length > 0 && filteredAssets.length === 0 && (
          <PanelNotice tone="info">{t("scenePanel.noAssetsMatchQuery", { query })}</PanelNotice>
        )}
        {assets.length === 0 && <PanelNotice tone="info">{t("thumbnailPanel.noImages")}</PanelNotice>}
      </div>
    </section>
  );
}

function GalleryItemEditModal({ item, onChange, onClose }) {
  const { t } = useTranslation("showroomEditor");
  const titleInputRef = useRef(null);

  return (
    <Modal
      title={t("mediaPanel.editItemTitle")}
      variant="bare"
      className="v2-gallery-edit-modal"
      overlayClassName="v2-gallery-edit-overlay"
      initialFocusRef={titleInputRef}
      onClose={onClose}
    >
      <div
        className="v2-gallery-edit-modal__content"
      >
        <div className="v2-gallery-edit-modal__head">
          {item.url ? (
            <img className="v2-gallery-edit-modal__thumb" src={item.url} alt="" />
          ) : (
            <span className="v2-gallery-edit-modal__thumb v2-gallery-edit-modal__thumb--empty"><Image size={14} /></span>
          )}
          <strong className="v2-gallery-edit-modal__title">{t("mediaPanel.editItemTitle")}</strong>
          <button type="button" className="v2-toolbar-btn v2-gallery-edit-modal__close" onClick={onClose} aria-label={t("mediaPanel.closeEditor")}>
            <X size={14} />
          </button>
        </div>
        <div className="v2-media-gallery-item__fields">
          <label>
            <span>{t("mediaPanel.titleLabel")}</span>
            <input
              ref={titleInputRef}
              value={displayGalleryTitle(item)}
              onChange={(event) => onChange({ title: event.target.value })}
              placeholder={t("mediaPanel.titlePlaceholder")}
            />
          </label>
          <label>
            <span>{t("mediaPanel.descriptionLabel")}</span>
            <textarea
              rows={3}
              value={item.description}
              onChange={(event) => onChange({ description: event.target.value })}
              placeholder={t("mediaPanel.descriptionPlaceholder")}
            />
          </label>
          <label>
            <span>{t("mediaPanel.altTextLabel")}</span>
            <input
              value={item.altText}
              onChange={(event) => onChange({ altText: event.target.value })}
              placeholder={t("mediaPanel.altTextPlaceholder")}
            />
          </label>
        </div>
      </div>
    </Modal>
  );
}
