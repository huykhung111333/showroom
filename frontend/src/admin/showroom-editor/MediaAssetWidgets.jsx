import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Copy, Ellipsis, Image, Trash2, Upload } from "lucide-react";
import { AdminError, ConfirmDialog } from "../AdminCommon";
import { cancelUpload, completeUpload, createUpload, loadUploadCapabilities, uploadAssetFile } from "../adminApi";
import { buildAssetStorageKey, fileExtension, resolveContentType } from "../assetUploadHelpers";

/**
 * X3 (MAINT-001): small widgets shared by ScenePanel and MediaGalleryInspector
 * (asset thumbnails, the lightbox, the placement row action menu, and the
 * inline drag/drop upload form), extracted verbatim out of
 * ShowroomEditorPage.jsx — no behavior change, just moved. See
 * tasks/plan.md Phase 6 for the full X3 sequencing notes.
 */
export function AssetPreviewThumb({ url }) {
  const { t } = useTranslation("showroomEditor");
  const [failedUrl, setFailedUrl] = useState(null);
  if (!url || failedUrl === url) {
    return (
      <span className="v2-tree-thumb v2-tree-thumb--empty" role="img" aria-label={t("mediaPanel.previewUnavailable")} title={t("mediaPanel.previewUnavailable")}>
        <Image size={14} />
      </span>
    );
  }
  return <img className="v2-tree-thumb" src={url} alt="" loading="lazy" onError={() => setFailedUrl(url)} />;
}

export function ImageLightbox({ src, onClose }) {
  useEffect(() => {
    if (!src) return undefined;
    function handleKeyDown(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [src, onClose]);

  if (!src) return null;
  return (
    <div className="v2-lightbox" role="dialog" aria-modal="true" onClick={onClose}>
      <img src={src} alt="" onClick={(event) => event.stopPropagation()} />
    </div>
  );
}

export function PlacementActionMenu({ placementLabel, onDuplicate, onRemove }) {
  const { t } = useTranslation("showroomEditor");
  const [open, setOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    function closeOnOutside(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }
    function closeOnEscape(event) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOnOutside);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  function run(action) {
    setOpen(false);
    action();
  }

  return (
    <div className="v2-row-menu" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={t("scenePanel.moreActionsFor", { label: placementLabel })}
        aria-expanded={open}
        aria-haspopup="menu"
        title={t("scenePanel.moreActions")}
        onClick={() => setOpen((value) => !value)}
      >
        <Ellipsis size={15} />
      </button>
      {open && (
        <div className="v2-row-menu-popover" role="menu">
          <button type="button" role="menuitem" onClick={() => run(onDuplicate)}>
            <Copy size={13} /> {t("scenePanel.duplicate")}
          </button>
          <button type="button" role="menuitem" className="danger" onClick={() => { setOpen(false); setConfirmRemove(true); }}>
            <Trash2 size={13} /> {t("scenePanel.remove")}
          </button>
        </div>
      )}
      {confirmRemove && (
        <ConfirmDialog
          title={t("scenePanel.removePlacementTitle")}
          description={t("scenePanel.removePlacementDescription", { label: placementLabel })}
          confirmLabel={t("scenePanel.remove")}
          confirmVariant="danger"
          onConfirm={() => { setConfirmRemove(false); onRemove(); }}
          onCancel={() => setConfirmRemove(false)}
        />
      )}
    </div>
  );
}

const UPLOAD_KIND_RULES = {
  MODEL: { extensions: [".glb", ".gltf"], accept: ".glb,.gltf", labelKey: "assetUpload.modelKind", typesLabelKey: "assetUpload.modelTypesLabel", dropSubKey: "assetUpload.modelDropSub" },
  IMAGE: { extensions: [".png", ".jpg", ".jpeg", ".webp"], accept: ".png,.jpg,.jpeg,.webp", labelKey: "assetUpload.imageKind", typesLabelKey: "assetUpload.imageTypesLabel", dropSubKey: "assetUpload.imageDropSub" },
};

// With no kind toggle in the UI, the kind is inferred from the file's own
// extension once one is picked/dropped — extensions never overlap between
// MODEL and IMAGE, so this is unambiguous.
function detectKindFromFilename(filename, allowedKinds) {
  const extension = fileExtension(filename);
  return allowedKinds.find((candidate) => UPLOAD_KIND_RULES[candidate].extensions.includes(extension)) ?? null;
}

export function ShowroomAssetUpload({ adminApiKey, allowedKinds = ["MODEL", "IMAGE"], onBusyChange, onUploaded }) {
  const { t } = useTranslation("showroomEditor");
  const inputRef = useRef(null);
  const controllerRef = useRef(null);
  const pendingAssetIdRef = useRef(null);
  const isMultiKind = allowedKinds.length > 1;
  const [kind, setKind] = useState(isMultiKind ? null : allowedKinds[0] ?? "IMAGE");
  const [capabilities, setCapabilities] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [upload, setUpload] = useState({
    file: null,
    phase: "idle",
    progress: 0,
    asset: null,
    error: null,
  });
  const kindRules = kind ? UPLOAD_KIND_RULES[kind] : null;
  const combinedAccept = allowedKinds.map((candidate) => UPLOAD_KIND_RULES[candidate].accept).join(",");

  useEffect(() => {
    const controller = new AbortController();
    loadUploadCapabilities(adminApiKey, { signal: controller.signal })
      .then(setCapabilities)
      .catch((error) => {
        if (error.name !== "AbortError") setUpload((current) => ({ ...current, error }));
      });
    return () => controller.abort();
  }, [adminApiKey]);

  const busy = ["creating", "uploading", "validating"].includes(upload.phase);

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  // Guards against an upload left in-flight on the server (asset created,
  // file never finished) if this panel unmounts mid-upload, e.g. the user
  // switches tabs or closes the editor before the upload settles.
  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      const pendingAssetId = pendingAssetIdRef.current;
      if (pendingAssetId) {
        cancelUpload(pendingAssetId, adminApiKey).catch(() => {});
      }
    };
  }, [adminApiKey]);

  const uploadUnavailable = Boolean(capabilities && !capabilities.directUpload);
  const dropzoneDisabled = busy || uploadUnavailable;
  const extension = upload.file ? fileExtension(upload.file.name) : "";
  const invalidType = Boolean(upload.file && !kindRules.extensions.includes(extension));
  const tooLarge = Boolean(
    upload.file &&
    capabilities?.maxBytesByKind?.[kind] &&
    upload.file.size > capabilities.maxBytesByKind[kind],
  );

  function selectFile(file) {
    if (!file) return;
    if (isMultiKind) setKind(detectKindFromFilename(file.name, allowedKinds) ?? allowedKinds[0]);
    setUpload({ file, phase: "idle", progress: 0, asset: null, error: null });
  }

  async function startUpload() {
    if (!upload.file || invalidType || tooLarge || busy || !capabilities?.directUpload) return;
    const file = upload.file;
    const extension = fileExtension(file.name);
    const key = buildAssetStorageKey(kind, file.name);
    const controller = new AbortController();
    controllerRef.current = controller;

    setUpload((current) => ({ ...current, phase: "creating", progress: 0, asset: null, error: null }));
    try {
      const prepared = await createUpload({
        key,
        kind,
        filename: file.name,
        declaredSizeBytes: file.size,
        declaredContentType: resolveContentType(file, extension),
        name: file.name.slice(0, -extension.length) || (kind === "IMAGE" ? "Image" : "Model"),
      }, adminApiKey);
      pendingAssetIdRef.current = prepared.asset.id;
      setUpload((current) => ({ ...current, phase: "uploading", asset: prepared.asset }));
      await uploadAssetFile(prepared.upload, file, {
        signal: controller.signal,
        onProgress: (progress) => setUpload((current) => ({ ...current, progress })),
      });
      setUpload((current) => ({ ...current, phase: "validating", progress: 100 }));
      const completed = await completeUpload(prepared.asset.id, adminApiKey);
      pendingAssetIdRef.current = null;
      if (completed.status !== "READY") {
        setUpload((current) => ({ ...current, phase: "invalid", asset: completed }));
        return;
      }
      setUpload({ file: null, phase: "ready", progress: 100, asset: completed, error: null });
      onUploaded(completed);
    } catch (error) {
      if (error.name !== "AbortError") {
        setUpload((current) => ({ ...current, phase: "failed", error }));
      }
    } finally {
      controllerRef.current = null;
    }
  }

  async function cancel() {
    controllerRef.current?.abort();
    const assetId = upload.asset?.id;
    if (!assetId) {
      pendingAssetIdRef.current = null;
      setUpload({ file: null, phase: "cancelled", progress: 0, asset: null, error: null });
      return;
    }
    try {
      const asset = await cancelUpload(assetId, adminApiKey);
      pendingAssetIdRef.current = null;
      setUpload({ file: null, phase: "cancelled", progress: 0, asset, error: null });
    } catch (error) {
      setUpload((current) => ({ ...current, phase: "failed", error }));
    }
  }

  return (
    <section
      className="v2-inline-upload"
      aria-label={kindRules ? t("assetUpload.uploadLocalKind", { kind: t(kindRules.labelKey) }) : t("assetUpload.uploadLocalAny")}
    >
      <div
        className={`v2-dropzone${dragging ? " v2-dropzone--over" : ""}${dropzoneDisabled ? " v2-dropzone--disabled" : ""}`}
        role="button"
        tabIndex={dropzoneDisabled ? -1 : 0}
        aria-disabled={dropzoneDisabled}
        onClick={() => !dropzoneDisabled && inputRef.current?.click()}
        onKeyDown={(event) => {
          if (!dropzoneDisabled && (event.key === "Enter" || event.key === " ")) inputRef.current?.click();
        }}
        onDragOver={(event) => { event.preventDefault(); if (!dropzoneDisabled) setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (!dropzoneDisabled) selectFile(event.dataTransfer.files?.[0]);
        }}
      >
        <Upload size={20} />
        <strong>
          {upload.file
            ? upload.file.name
            : kindRules
            ? t("assetUpload.dropLocalKind", { kind: t(kindRules.labelKey) })
            : t("assetUpload.dropLocalAny")}
        </strong>
        <span className="v2-dropzone-sub">{kindRules ? t(kindRules.dropSubKey) : t("assetUpload.combinedTypesSub")}</span>
        <input
          ref={inputRef}
          hidden
          type="file"
          accept={kindRules ? kindRules.accept : combinedAccept}
          disabled={dropzoneDisabled}
          onChange={(event) => {
            selectFile(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </div>
      {uploadUnavailable && (
        <div className="v2-upload-unavailable">
          <span>{t("assetUpload.directUploadUnavailable", { provider: capabilities.provider })}</span>
          <a className="v2-toolbar-btn" href="/admin/assets/upload" target="_blank" rel="noreferrer">
            {t("assetUpload.openAssetUpload")}
          </a>
        </div>
      )}
      {invalidType && (
        <p className="v2-panel-msg v2-panel-msg--error">
          {t("assetUpload.chooseFileType", { types: kindRules ? t(kindRules.typesLabelKey) : t("assetUpload.combinedTypesLabel") })}
        </p>
      )}
      {tooLarge && <p className="v2-panel-msg v2-panel-msg--error">{t("assetUpload.exceedsSizeLimit", { kind: kind === "IMAGE" ? t("scenePanel.image").toLowerCase() : t("scenePanel.model").toLowerCase() })}</p>}
      {upload.error && <AdminError error={upload.error} />}
      {busy && <progress max="100" value={upload.progress} />}
      {upload.file && (
        <div className="v2-inline-upload-actions">
          <button type="button" className="v2-toolbar-btn" disabled={invalidType || tooLarge || busy || !capabilities?.directUpload} onClick={startUpload}>
            {busy ? `${upload.phase}…` : kind === "IMAGE" ? t("assetUpload.uploadImage") : t("assetUpload.uploadAndAdd")}
          </button>
          <button type="button" className="v2-toolbar-btn" onClick={busy ? cancel : () => setUpload({ file: null, phase: "idle", progress: 0, asset: null, error: null })}>
            {busy ? t("assetUpload.cancel") : t("assetUpload.clear")}
          </button>
        </div>
      )}
      {upload.phase === "invalid" && (
        <div className="v2-upload-unavailable v2-panel-msg--error">
          <span>
            {upload.asset?.validationErrors?.length
              ? t("assetUpload.validationFailed", { messages: upload.asset.validationErrors.map((item) => item.message).join("; ") })
              : t("assetUpload.uploadCompletedValidationFailed")}
          </span>
          {upload.asset?.id && (
            <a
              className="v2-toolbar-btn"
              href={`/admin/assets/${encodeURIComponent(upload.asset.id)}/edit`}
              target="_blank"
              rel="noreferrer"
            >
              {t("assetUpload.openAsset")}
            </a>
          )}
        </div>
      )}
    </section>
  );
}
