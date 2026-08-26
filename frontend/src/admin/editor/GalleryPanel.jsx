import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDown,
  ArrowUp,
  Camera,
  ChevronDown,
  Check,
  Eye,
  GripVertical,
  ImagePlus,
  BadgeCheck,
  Star,
  Trash2,
  X,
} from "lucide-react";
import {
  cancelUpload,
  completeUpload,
  createUpload,
  loadAdminAsset,
  loadAdminAssetsPage,
  loadUploadCapabilities,
  uploadAssetFile,
} from "../adminApi";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { EditorIconButton } from "./EditorIconButton";
import { EditorSection, EditorSectionHeader } from "./EditorPanelPrimitives";
import { duplicateCandidateCount, hasDuplicateCandidates } from "./galleryDuplicateWarning";

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const MAX_GALLERY_IMAGES = 10;

export function GalleryPanel({ adminApiKey }) {
  const { t } = useTranslation("editor");
  const gallery = useProductEditorStore((s) => s.draftConfig.gallery ?? []);
  const thumbnailAssetId = useProductEditorStore((s) => s.draftConfig.thumbnailAssetId);
  const addGalleryImage = useProductEditorStore((s) => s.addGalleryImage);
  const updateGalleryImage = useProductEditorStore((s) => s.updateGalleryImage);
  const removeGalleryImage = useProductEditorStore((s) => s.removeGalleryImage);
  const reorderGalleryImage = useProductEditorStore((s) => s.reorderGalleryImage);
  const setDefaultGalleryImage = useProductEditorStore((s) => s.setDefaultGalleryImage);
  const setThumbnailAsset = useProductEditorStore((s) => s.setThumbnailAsset);
  const clearThumbnailAsset = useProductEditorStore((s) => s.clearThumbnailAsset);

  const [capabilities, setCapabilities] = useState(null);
  const [upload, setUpload] = useState({ file: null, target: null, phase: "idle", progress: 0, asset: null, error: null });
  const [previewIndex, setPreviewIndex] = useState(null);
  const [expandedImageId, setExpandedImageId] = useState(null);
  const [coverManagerOpen, setCoverManagerOpen] = useState(false);
  const [galleryManagerOpen, setGalleryManagerOpen] = useState(false);
  const [assetQuery, setAssetQuery] = useState("");
  const [unusedOnly, setUnusedOnly] = useState(false);
  const [imageLibrary, setImageLibrary] = useState({
    items: [],
    loading: false,
    loaded: false,
    error: null,
  });
  const dragIndexRef = useRef(null);
  const uploadControllerRef = useRef(null);
  const inputRef = useRef(null);

  const uploadKey = useMemo(() => suggestImageKey(upload.file), [upload.file]);
  const uploadError = validateImageUpload(t, upload.file, uploadKey, capabilities);
  const busy = ["checking", "creating", "uploading", "validating"].includes(upload.phase);
  const galleryAtCapacity = gallery.length >= MAX_GALLERY_IMAGES;
  const uploadTarget = coverManagerOpen ? "cover" : "gallery";
  const uploadDisabled = busy || (uploadTarget === "gallery" && galleryAtCapacity);
  const previewItem = Number.isInteger(previewIndex) ? gallery[previewIndex] : null;
  const currentThumbnail = useMemo(
    () => resolveThumbnailPreview(thumbnailAssetId, gallery, imageLibrary.items),
    [gallery, imageLibrary.items, thumbnailAssetId],
  );
  const filteredAssets = useMemo(
    () => imageLibrary.items
      .filter((asset) => matchesAssetSearch(asset, assetQuery))
      .filter((asset) => !unusedOnly || (asset.referencedBy?.length ?? 0) === 0),
    [assetQuery, imageLibrary.items, unusedOnly],
  );
  const selectedAssetInLibrary = useMemo(
    () => imageLibrary.items.some((asset) => asset.id === thumbnailAssetId),
    [imageLibrary.items, thumbnailAssetId],
  );

  useEffect(() => {
    if (!adminApiKey) return undefined;
    let active = true;
    const controller = new AbortController();
    setImageLibrary((state) => ({
      ...state,
      loading: true,
      error: null,
    }));
    loadAdminAssetsPage(adminApiKey, {
      kind: "IMAGE",
      status: "READY",
      limit: 48,
      excludePreviewOutputs: true,
      tags: ["PRODUCT_GALLERY", "CAPTURE"],
      signal: controller.signal,
    })
      .then((page) => {
        if (!active) return;
        setImageLibrary({
          items: sortImageAssets(page.data),
          loading: false,
          loaded: true,
          error: null,
        });
      })
      .catch((error) => {
        if (!active || error?.name === "AbortError") return;
        setImageLibrary({
          items: [],
          loading: false,
          loaded: true,
          error,
        });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [adminApiKey]);

  useEffect(() => {
    if (!adminApiKey || !thumbnailAssetId || !imageLibrary.loaded || selectedAssetInLibrary) return undefined;
    let active = true;
    loadAdminAsset(thumbnailAssetId, adminApiKey)
      .then((asset) => {
        if (!active || !asset || asset.kind !== "IMAGE") return;
        setImageLibrary((state) => ({
          ...state,
          items: sortImageAssets([...state.items, asset]),
        }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [adminApiKey, imageLibrary.loaded, selectedAssetInLibrary, thumbnailAssetId]);

  async function ensureCapabilities() {
    if (capabilities) return capabilities;
    setUpload((state) => ({ ...state, phase: "checking", error: null }));
    const next = await loadUploadCapabilities(adminApiKey);
    setCapabilities(next);
    setUpload((state) => ({ ...state, phase: state.file ? "picked" : "idle" }));
    return next;
  }

  async function handleFileSelected(file, target = uploadTarget) {
    if (!file) return;
    setUpload({ file, target, phase: "picked", progress: 0, asset: null, error: null });
    try {
      await ensureCapabilities();
    } catch (error) {
      setUpload((state) => ({ ...state, phase: "failed", error }));
    }
  }

  async function doUpload() {
    if (uploadError || !upload.file) return;
    const file = upload.file;
    const extension = getExtension(file.name);
    const controller = new AbortController();
    uploadControllerRef.current = controller;
    setUpload((state) => ({ ...state, phase: "creating", progress: 0, error: null }));
    try {
      const caps = await ensureCapabilities();
      if (caps?.maxBytesByKind?.IMAGE && file.size > caps.maxBytesByKind.IMAGE) {
        throw new Error(t("galleryPanel.errors.exceedsSizeLimit"));
      }
      const prepared = await createUpload({
        key: uploadKey,
        kind: "IMAGE",
        filename: file.name,
        declaredSizeBytes: file.size,
        declaredContentType: resolveImageContentType(extension),
        description: "Product gallery image",
        tags: ["PRODUCT_GALLERY"],
      }, adminApiKey);
      setUpload((state) => ({ ...state, phase: "uploading", asset: prepared.asset, progress: 0 }));
      await uploadAssetFile(prepared.upload, file, {
        signal: controller.signal,
        onProgress: (progress) => setUpload((state) => ({ ...state, progress })),
      });
      setUpload((state) => ({ ...state, phase: "validating", progress: 100 }));
      const completed = await completeUpload(prepared.asset.id, adminApiKey);
      if (completed.status === "READY") {
        setImageLibrary((state) => ({
          ...state,
          items: sortImageAssets([
            completed,
            ...state.items.filter((asset) => asset.id !== completed.id),
          ]),
        }));
        if (upload.target === "cover") {
          setThumbnailAsset(completed.id);
        } else if (!galleryAtCapacity) {
          addGalleryImage(completed);
        }
      }
      setUpload({
        file: null,
        target: upload.target,
        phase: completed.status === "READY" ? "ready" : "invalid",
        progress: 100,
        asset: completed,
        error: null,
      });
    } catch (error) {
      if (error.name !== "AbortError") {
        setUpload((state) => ({ ...state, phase: "failed", error }));
      }
    } finally {
      uploadControllerRef.current = null;
    }
  }

  async function cancelCurrentUpload() {
    uploadControllerRef.current?.abort();
    const asset = upload.asset;
    if (!asset || !["creating", "uploading", "validating"].includes(upload.phase)) {
      setUpload((state) => ({ ...state, phase: "cancelled", progress: 0 }));
      return;
    }
    try {
      await cancelUpload(asset.id, adminApiKey);
      setUpload((state) => ({ ...state, phase: "cancelled", progress: 0, error: null }));
    } catch (error) {
      setUpload((state) => ({ ...state, phase: "failed", error }));
    }
  }

  function handleDrop(index) {
    const from = dragIndexRef.current;
    dragIndexRef.current = null;
    if (from == null || from === index) return;
    reorderGalleryImage(from, index);
  }

  function moveImage(index, delta) {
    const next = Math.max(0, Math.min(gallery.length - 1, index + delta));
    if (next !== index) reorderGalleryImage(index, next);
  }

  return (
    <div className="pe-panel pe-gallery-panel">
      <div className="pe-media-summary-list">
        <section className="pe-media-summary">
          <div className="pe-media-summary__heading">
            <strong>{t("galleryPanel.thumbnail")}</strong>
            <span>{thumbnailAssetId ? t("galleryPanel.thumbnailSelected") : t("galleryPanel.thumbnailEmpty")}</span>
            <button className="pe-gallery-upload-trigger" type="button" onClick={() => setCoverManagerOpen(true)}>{t("galleryPanel.manageCover")}</button>
          </div>
          <p>{t("galleryPanel.thumbnailHelp")}</p>
          <div className="pe-media-summary__row">
            <span className="pe-media-summary__thumb">{currentThumbnail?.url ? <img alt="" src={currentThumbnail.url} /> : <ImagePlus size={18} />}</span>
            <span><strong>{currentThumbnail?.title || t("galleryPanel.noThumbnailSelected")}</strong></span>
          </div>
        </section>
        <section className="pe-media-summary">
          <div className="pe-media-summary__heading">
            <strong>{t("galleryPanel.gallery")}</strong>
            <span>{t("galleryPanel.imagesCount", { count: gallery.length })}</span>
            <button className="pe-gallery-upload-trigger" type="button" onClick={() => setGalleryManagerOpen(true)}>{t("galleryPanel.manageGallery")}</button>
          </div>
          <p>{t("galleryPanel.galleryHelp")}</p>
          <div className="pe-media-summary__row">
            <span className="pe-media-summary__thumb">{gallery[0]?.url ? <img alt="" src={gallery[0].url} /> : <ImagePlus size={18} />}</span>
            <span><strong>{gallery.length ? t("galleryPanel.imagesCount", { count: gallery.length }) : t("galleryPanel.noGalleryImagesYet")}</strong></span>
          </div>
        </section>
      </div>
      <div className="pe-media-quick-action">
        <strong>{t("galleryPanel.createImage")}</strong>
        <p>{t("galleryPanel.captureHint")}</p>
        <button type="button" className="pe-gallery-upload-trigger" data-testid="gallery-capture-preview" disabled>
          <Camera size={14} strokeWidth={2} />
          <span>{t("galleryPanel.captureCurrentView")}</span>
        </button>
      </div>
      {coverManagerOpen || galleryManagerOpen ? <div className={`pe-modal-overlay pe-media-manager ${coverManagerOpen ? "pe-cover-manager" : "pe-gallery-manager"}`} role="dialog" aria-modal="true" aria-label={coverManagerOpen ? t("galleryPanel.selectCover") : t("galleryPanel.gallery")} onMouseDown={() => { setCoverManagerOpen(false); setGalleryManagerOpen(false); }}>
        <div className={`pe-media-manager__surface ${coverManagerOpen ? "pe-cover-manager__surface" : "pe-gallery-manager__surface"}`} onMouseDown={(event) => event.stopPropagation()}>
          <div className="pe-media-manager__header"><h2>{coverManagerOpen ? t("galleryPanel.thumbnail") : <>{t("galleryPanel.gallery")} <span className="pe-media-manager__count">{t("galleryPanel.imagesCount", { count: gallery.length })} / {MAX_GALLERY_IMAGES}</span></>}</h2><button type="button" onClick={() => { setCoverManagerOpen(false); setGalleryManagerOpen(false); }} aria-label={t("galleryPanel.close")}><X size={18} /></button></div>
      <EditorSection className={`pe-cover-selected-pane${galleryManagerOpen ? " is-hidden" : ""}`}>
        <EditorSectionHeader
          actions={(
            <div className="pe-gallery-header-actions">
              {thumbnailAssetId ? <button className="pe-gallery-upload-trigger" type="button" onClick={clearThumbnailAsset}>
                <Trash2 size={13} strokeWidth={2} />
                <span>{t("galleryPanel.clearThumbnail")}</span>
              </button> : null}
            </div>
          )}
          meta={thumbnailAssetId ? t("galleryPanel.thumbnailSelected") : t("galleryPanel.thumbnailEmpty")}
        >
          {t("galleryPanel.thumbnail")}
        </EditorSectionHeader>
        <p className="pe-gallery-section-copy">{t("galleryPanel.thumbnailHelp")}</p>
        <div className={`pe-thumbnail-card${currentThumbnail ? "" : " is-empty"}`}>
          <div className="pe-thumbnail-card__media">
            {currentThumbnail?.url ? (
              <img alt="" src={currentThumbnail.url} />
            ) : (
              <span>{t("galleryPanel.noThumbnailSelected")}</span>
            )}
          </div>
          <div className="pe-thumbnail-card__content">
            <strong>{currentThumbnail?.title || t("galleryPanel.thumbnailPreviewTitle")}</strong>
            <span>{currentThumbnail?.meta || t("galleryPanel.thumbnailPreviewHint")}</span>
            <code>{currentThumbnail?.key || t("galleryPanel.thumbnailCatalogUsage")}</code>
          </div>
        </div>
        <p className="pe-gallery-inline-note">{t("galleryPanel.thumbnailShortcutHint")}</p>
      </EditorSection>

      <EditorSection className="pe-editor-section--flush pe-gallery-picker-upload pe-gallery-library-pane">
        <div className="pe-media-picker pe-gallery-library" role="region" aria-label={coverManagerOpen ? t("galleryPanel.selectCover") : t("galleryPanel.addImages")}>
          <div className="pe-media-picker__header"><strong>{coverManagerOpen ? t("galleryPanel.selectCover") : t("galleryPanel.gallery")}</strong></div>
          <div className="pe-media-picker__filters"><input className="pe-asset-search pe-gallery-asset-search" type="search" value={assetQuery} onChange={(event) => setAssetQuery(event.target.value)} placeholder={t("galleryPanel.searchImageAssets")} aria-label={t("galleryPanel.searchImageAssets")} /><label className="pe-label pe-label--inline"><input type="checkbox" checked={unusedOnly} onChange={(event) => setUnusedOnly(event.target.checked)} /><span>{t("galleryPanel.unusedOnly")}</span></label></div>
          {imageLibrary.loading ? <p className="pe-muted pe-asset-list-state">{t("galleryPanel.loadingImageLibrary")}</p> : null}
          {imageLibrary.error ? <p className="pe-error pe-asset-list-state pe-asset-list-state--error" role="alert">{t("galleryPanel.imageLibraryLoadFailed")}</p> : null}
          {!imageLibrary.loading && !imageLibrary.error && filteredAssets.length === 0 ? <p className="pe-muted pe-asset-list-state">{t("galleryPanel.noImageAssets")}</p> : null}
          {filteredAssets.length > 0 ? <div className="pe-thumbnail-asset-list" role="list">
            {filteredAssets.map((asset) => {
              const isSelected = asset.id === thumbnailAssetId;
              const isAdded = gallery.some((item) => item.assetId === asset.id);
              const isActive = coverManagerOpen ? isSelected : isAdded;
              const isDisabled = coverManagerOpen ? isSelected : galleryAtCapacity || isAdded;
              return <button
                className={`pe-thumbnail-asset-card${isActive ? " is-active" : ""}`}
                key={asset.id}
                type="button"
                disabled={isDisabled}
                onClick={() => {
                  if (coverManagerOpen) setThumbnailAsset(asset.id);
                  else if (!galleryAtCapacity && !isAdded) addGalleryImage(asset);
                }}
                role="listitem"
              >
              <span className="pe-thumbnail-asset-card__media">{asset.publicUrl ? <img alt="" src={asset.publicUrl} /> : <span>{t("galleryPanel.noImage")}</span>}</span>
              <span className="pe-thumbnail-asset-card__body"><strong>{resolveAssetName(asset)}</strong><span>{asset.key}</span></span>
              <span className="pe-thumbnail-asset-card__badge">
                {coverManagerOpen
                  ? (isSelected ? t("galleryPanel.thumbnailSelectedBadge") : t("galleryPanel.useAsThumbnail"))
                  : (isAdded ? t("galleryPanel.added") : t("galleryPanel.addImages"))}
              </span>
            </button>;
            })}
          </div> : null}
        </div>
        <div
          className={`pe-gallery-dropzone${uploadDisabled ? " is-disabled" : ""}`}
          onClick={() => !uploadDisabled && inputRef.current?.click()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            if (!uploadDisabled) handleFileSelected(event.dataTransfer.files?.[0], uploadTarget);
          }}
          role="button"
          tabIndex={uploadDisabled ? -1 : 0}
          onKeyDown={(event) => {
            if ((event.key === "Enter" || event.key === " ") && !uploadDisabled) {
              event.preventDefault();
              inputRef.current?.click();
            }
          }}
        >
          <ImagePlus size={18} strokeWidth={1.7} />
          <span>{t("galleryPanel.dropOrClick")}</span>
          <small>PNG, JPG, JPEG, WEBP</small>
          <input
            ref={inputRef}
            type="file"
            accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
            hidden
            disabled={uploadDisabled}
            onChange={(event) => {
              handleFileSelected(event.target.files?.[0], uploadTarget);
              event.target.value = "";
            }}
          />
        </div>
        {!coverManagerOpen && galleryAtCapacity ? <p className="pe-warning" role="status">{t("galleryPanel.galleryLimit", { count: MAX_GALLERY_IMAGES })}</p> : null}
        {upload.file && (
          <div className="pe-gallery-upload-card">
            <div>
              <strong>{upload.file.name}</strong>
              <small>{formatBytes(upload.file.size)}</small>
              {uploadKey && <code>{uploadKey}</code>}
            </div>
            <div className="pe-gallery-upload-actions">
              <button className="pe-btn pe-btn--xs" type="button" disabled={busy || Boolean(uploadError)} onClick={doUpload}>
                {busy ? t("galleryPanel.uploading") : t("galleryPanel.upload")}
              </button>
              <EditorIconButton aria-label={t("galleryPanel.clearSelectedImage")} tooltip={t("galleryPanel.clearSelectedImage")} disabled={busy} onClick={() => setUpload({ file: null, target: null, phase: "idle", progress: 0, asset: null, error: null })}>
                <X size={14} strokeWidth={2} />
              </EditorIconButton>
            </div>
          </div>
        )}
        {busy && (
          <div className="pe-gallery-progress">
            <progress max="100" value={upload.progress} />
            <EditorIconButton aria-label={t("galleryPanel.cancelUpload")} tooltip={t("galleryPanel.cancelUpload")} tone="danger" onClick={cancelCurrentUpload}>
              <X size={14} strokeWidth={2} />
            </EditorIconButton>
          </div>
        )}
        {uploadError && <p className="pe-error" role="alert">{uploadError}</p>}
        {upload.phase === "ready" && <p className="pe-muted">{t(upload.target === "cover" ? "galleryPanel.uploadedAndSetCover" : "galleryPanel.uploadedAndAdded")}</p>}
        {upload.phase === "ready" && hasDuplicateCandidates(upload.asset) && (
          <p className="pe-warning" role="status">
            {t("galleryPanel.possibleDuplicate", { count: duplicateCandidateCount(upload.asset) })}
          </p>
        )}
        {upload.phase === "invalid" && <p className="pe-error" role="alert">{t("galleryPanel.uploadedNotReady")}</p>}
        {upload.phase === "cancelled" && <p className="pe-muted">{t("galleryPanel.uploadCancelled")}</p>}
        {upload.error && <p className="pe-error" role="alert">{upload.error.message ?? String(upload.error)}</p>}
      </EditorSection>

      <EditorSection className={`pe-gallery-selected-pane${coverManagerOpen ? " is-hidden" : ""}`}>
        <EditorSectionHeader meta={thumbnailAssetId ? t("galleryPanel.defaultSelected") : t("galleryPanel.noDefault")}>{t("galleryPanel.images")}</EditorSectionHeader>
        <p className="pe-gallery-section-copy">{t("galleryPanel.galleryHelp")}</p>
        {gallery.length === 0 ? (
          <p className="pe-muted pe-gallery-empty">{t("galleryPanel.noGalleryImagesYet")}</p>
        ) : (
          <div className="pe-gallery-list" role="list">
            {gallery.map((item, index) => {
              const isDefault = item.assetId && item.assetId === thumbnailAssetId;
              const isExpanded = expandedImageId === item.id;
              return (
                <article
                  className={`pe-gallery-item${isDefault ? " is-default" : ""}`}
                  draggable
                  key={item.id}
                  onDragStart={() => { dragIndexRef.current = index; }}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={() => handleDrop(index)}
                  role="listitem"
                >
                  <div className="pe-gallery-item-main">
                    <span className="pe-gallery-drag-handle" aria-hidden="true">
                      <GripVertical size={14} strokeWidth={2} />
                    </span>
                    <button className="pe-gallery-thumb" type="button" onClick={() => setPreviewIndex(index)} aria-label={t("galleryPanel.previewNamed", { name: item.title || item.key || t("galleryPanel.galleryImage") })}>
                      {item.url ? <img alt="" src={item.url} /> : <span>{t("galleryPanel.noImage")}</span>}
                      {isDefault ? (
                        <span className="pe-gallery-default-corner" aria-hidden="true" title={t("galleryPanel.defaultThumbnail")}>
                          <BadgeCheck size={13} strokeWidth={2.2} />
                        </span>
                      ) : null}
                    </button>
                    <div className="pe-gallery-fields">
                      <div className="pe-gallery-title-row">
                        <strong>{item.title || filenameFromKey(item.key) || t("galleryPanel.untitledImage")}</strong>
                      </div>
                      <span className="pe-gallery-alt">{item.altText || t("galleryPanel.noAltText")}</span>
                      <span className="pe-gallery-key" title={item.key}>{item.key || item.assetId || t("galleryPanel.unlinkedImage")}</span>
                    </div>
                    <div className="pe-gallery-actions">
                      <EditorIconButton aria-label={t("galleryPanel.moveImageUp")} tooltip={t("galleryPanel.moveImageUp")} disabled={index === 0} onClick={() => moveImage(index, -1)}>
                        <ArrowUp size={14} strokeWidth={2} />
                      </EditorIconButton>
                      <EditorIconButton aria-label={t("galleryPanel.moveImageDown")} tooltip={t("galleryPanel.moveImageDown")} disabled={index === gallery.length - 1} onClick={() => moveImage(index, 1)}>
                        <ArrowDown size={14} strokeWidth={2} />
                      </EditorIconButton>
                      <EditorIconButton aria-label={t("galleryPanel.setDefaultImage")} tooltip={t("galleryPanel.setAsProductThumbnail")} disabled={isDefault || !item.assetId} onClick={() => setDefaultGalleryImage(item.id)}>
                        {isDefault ? <Check size={14} strokeWidth={2} /> : <Star size={14} strokeWidth={2} />}
                      </EditorIconButton>
                      <EditorIconButton aria-label={t("galleryPanel.previewImage")} tooltip={t("galleryPanel.previewImage")} onClick={() => setPreviewIndex(index)}>
                        <Eye size={14} strokeWidth={2} />
                      </EditorIconButton>
                      <EditorIconButton
                        active={isExpanded}
                        aria-label={t("galleryPanel.editImageDescription")}
                        tooltip={t("galleryPanel.editDescription")}
                        onClick={() => setExpandedImageId(isExpanded ? null : item.id)}
                      >
                        <ChevronDown className={isExpanded ? "is-rotated" : ""} size={14} strokeWidth={2} />
                      </EditorIconButton>
                      <EditorIconButton aria-label={t("galleryPanel.removeImageFromGallery")} tooltip={t("galleryPanel.removeFromGallery")} tone="danger" onClick={() => removeGalleryImage(item.id)}>
                        <Trash2 size={14} strokeWidth={2} />
                      </EditorIconButton>
                    </div>
                  </div>
                  {isExpanded ? (
                    <div className="pe-gallery-details">
                      <div className="pe-gallery-details-header">
                        <span>{t("galleryPanel.editMetadata")}</span>
                      </div>
                      <input
                        aria-label={t("galleryPanel.imageTitle")}
                        placeholder={t("galleryPanel.imageTitle")}
                        value={item.title ?? ""}
                        onChange={(event) => updateGalleryImage(item.id, { title: event.target.value })}
                      />
                      <input
                        aria-label={t("galleryPanel.altText")}
                        placeholder={t("galleryPanel.altText")}
                        value={item.altText ?? ""}
                        onChange={(event) => updateGalleryImage(item.id, { altText: event.target.value })}
                      />
                      <textarea
                        aria-label={t("galleryPanel.imageDescription")}
                        placeholder={t("galleryPanel.optionalDescription")}
                        rows={3}
                        value={item.description ?? ""}
                        onChange={(event) => updateGalleryImage(item.id, { description: event.target.value })}
                      />
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </EditorSection>
        </div>
      </div> : null}

      {previewItem && (
        <GalleryPreviewModal
          item={previewItem}
          onClose={() => setPreviewIndex(null)}
        />
      )}
    </div>
  );
}

function GalleryPreviewModal({ item, onClose }) {
  const { t } = useTranslation("editor");
  return (
    <div className="pe-modal-overlay pe-gallery-lightbox" role="dialog" aria-modal="true" aria-label={t("galleryPanel.previewModalLabel")} onClick={onClose}>
      <button className="pe-gallery-lightbox__close" type="button" aria-label={t("galleryPanel.close")} onClick={onClose}>x</button>
      {item.url ? (
        <img alt={item.altText || item.title || ""} src={item.url} onClick={(event) => event.stopPropagation()} />
      ) : (
        <p className="pe-muted" onClick={(event) => event.stopPropagation()}>{t("galleryPanel.noImageUrlAvailable")}</p>
      )}
    </div>
  );
}

function resolveThumbnailPreview(thumbnailAssetId, gallery, assets) {
  if (!thumbnailAssetId) return null;
  const galleryMatch = gallery.find((item) => item.assetId === thumbnailAssetId);
  if (galleryMatch) {
    return {
      url: galleryMatch.url ?? null,
      title: galleryMatch.title || filenameFromKey(galleryMatch.key),
      meta: galleryMatch.altText || galleryMatch.description || "",
      key: galleryMatch.key || galleryMatch.assetId || "",
    };
  }
  const assetMatch = assets.find((asset) => asset.id === thumbnailAssetId);
  if (!assetMatch) return null;
  return {
    url: assetMatch.publicUrl ?? null,
    title: resolveAssetName(assetMatch),
    meta: assetMatch.status === "READY" ? "" : assetMatch.status,
    key: assetMatch.key || assetMatch.id,
  };
}

function sortImageAssets(items) {
  return [...(Array.isArray(items) ? items : [])]
    .filter((asset) => asset?.kind === "IMAGE")
    .sort((left, right) => {
      const leftTime = Date.parse(left?.updatedAt ?? left?.createdAt ?? 0) || 0;
      const rightTime = Date.parse(right?.updatedAt ?? right?.createdAt ?? 0) || 0;
      return rightTime - leftTime;
    });
}

function matchesAssetSearch(asset, query) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    asset?.key,
    asset?.metadata?.name,
    asset?.filename,
    asset?.id,
  ].filter(Boolean).join(" ").toLowerCase();
  return haystack.includes(needle);
}

function resolveAssetName(asset) {
  return asset?.metadata?.name || filenameFromKey(asset?.key) || asset?.id || "";
}

function validateImageUpload(t, file, key, capabilities) {
  if (!file) return null;
  const extension = getExtension(file.name);
  if (!IMAGE_EXTENSIONS.has(extension)) return t("galleryPanel.errors.mustBeImageFormat");
  if (!key) return t("galleryPanel.errors.couldNotGenerateKey");
  const maxSize = capabilities?.maxBytesByKind?.IMAGE;
  if (maxSize && file.size > maxSize) return t("galleryPanel.errors.exceedsImageSizeLimit");
  return null;
}

function suggestImageKey(file) {
  if (!file?.name) return "";
  const extension = getExtension(file.name);
  const stem = file.name
    .slice(0, file.name.length - extension.length)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "gallery-image";
  const unique = Math.random().toString(36).slice(2, 10);
  return `images/${stem}-${unique}${extension}`;
}

function filenameFromKey(key) {
  if (!key) return "";
  const parts = String(key).split("/");
  return parts[parts.length - 1] || "";
}

function resolveImageContentType(extension) {
  if (extension === ".png") return "image/png";
  if (extension === ".webp") return "image/webp";
  return "image/jpeg";
}

function getExtension(filename) {
  const index = filename?.lastIndexOf(".") ?? -1;
  return index >= 0 ? filename.slice(index).toLowerCase() : "";
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "";
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}
