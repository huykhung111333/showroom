import { useMemo, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useGLTF } from "@react-three/drei";
import { Check, ChevronDown, RefreshCw, Upload, X } from "lucide-react";
import {
  cancelUpload,
  completeUpload,
  createUpload,
  loadAdminAssetsPage,
  loadUploadCapabilities,
  uploadAssetFile,
} from "../adminApi";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { AdminError } from "../AdminCommon";
import { EditorIconButton } from "./EditorIconButton";
import { EditorSection, EditorSectionHeader } from "./EditorPanelPrimitives";

const PAGE_SIZE = 8;

function DropZone({ disabled, onFile }) {
  const { t } = useTranslation("editor");
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef(null);

  const handleDragOver = useCallback((e) => {
    e.preventDefault();
    if (!disabled) setIsDragging(true);
  }, [disabled]);

  const handleDragLeave = useCallback((e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setIsDragging(false);
  }, []);

  const handleDrop = useCallback((e) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled) return;
    const file = e.dataTransfer.files?.[0];
    if (file) onFile(file);
  }, [disabled, onFile]);

  const handleKeyDown = useCallback((e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      inputRef.current?.click();
    }
  }, []);

  return (
    <div
      className={`pe-dropzone${isDragging ? " pe-dropzone--active" : ""}${disabled ? " pe-dropzone--disabled" : ""}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={handleKeyDown}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={t("assetPanel.dropModelFile")}
      aria-disabled={disabled}
    >
      <Upload size={22} className="pe-dropzone-icon" strokeWidth={1.5} />
      <p className="pe-dropzone-text">
        {t("assetPanel.dragAndDrop")} <span className="pe-ext-badge">.glb</span>{" "}
        <span className="pe-ext-badge">.gltf</span>
        <br />
        {t("assetPanel.orText")} <span className="pe-dropzone-link">{t("assetPanel.clickToBrowse")}</span>
      </p>
      <input
        ref={inputRef}
        type="file"
        accept=".glb,.gltf"
        style={{ display: "none" }}
        disabled={disabled}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}

function PreviewThumb({ url, size = 40 }) {
  if (!url) {
    return (
      <span
        aria-hidden="true"
        style={{
          width: size,
          height: size,
          borderRadius: 8,
          border: "1px solid var(--pe-border)",
          background: "var(--pe-surface2)",
          flexShrink: 0,
          display: "inline-block",
        }}
      />
    );
  }
  return (
    <img
      src={url}
      alt=""
      loading="lazy"
      style={{
        width: size,
        height: size,
        objectFit: "cover",
        borderRadius: 8,
        border: "1px solid var(--pe-border)",
        flexShrink: 0,
      }}
    />
  );
}

function AssetSearchList({ assets, currentAssetId, error, loading, loadingAssetId, loadingPhase, onAssign, onRetry }) {
  const { t } = useTranslation("editor");
  const [search, setSearch] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const preloadedRef = useRef(new Set());

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((a) => {
      if (!q) return true;
      const name = (a.metadata?.name ?? "").toLowerCase();
      return name.includes(q) || a.key.toLowerCase().includes(q);
    });
  }, [assets, search]);

  function handleSearch(e) {
    setSearch(e.target.value);
    setVisibleCount(PAGE_SIZE);
  }

  const visible = filtered.slice(0, visibleCount);
  const hasMore = filtered.length > visibleCount;

  const preloadAsset = useCallback((asset) => {
    if (!asset?.publicUrl || asset.id === currentAssetId || preloadedRef.current.has(asset.publicUrl)) return;
    preloadedRef.current.add(asset.publicUrl);
    useGLTF.preload(asset.publicUrl);
  }, [currentAssetId]);

  if (loading) {
    return (
      <div className="pe-asset-list-state" role="status" aria-label={t("assetPanel.loadingModelLibrary")}>
        <div className="pe-asset-skeleton" />
        <div className="pe-asset-skeleton" />
        <span>{t("assetPanel.loadingModelLibraryEllipsis")}</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="pe-asset-list-state pe-asset-list-state--error" role="alert">
        <span>{error}</span>
        <EditorIconButton aria-label={t("assetPanel.retryLoadingModels")} tooltip={t("assetPanel.retryLoadingModels")} onClick={onRetry}>
          <RefreshCw size={14} strokeWidth={2} />
        </EditorIconButton>
      </div>
    );
  }

  if (assets.length === 0) {
    return <p className="pe-muted pe-asset-empty">{t("assetPanel.noReadyModelsYet")}</p>;
  }

  return (
    <div className="pe-asset-list-section">
      <input
        type="search"
        className="pe-asset-search"
        placeholder={t("assetPanel.searchByKey")}
        value={search}
        onChange={handleSearch}
      />
      {filtered.length === 0 ? (
        <p className="pe-muted" style={{ padding: "0.4rem 0" }}>{t("assetPanel.noResults")}</p>
      ) : (
        <ul className="pe-asset-list" role="listbox">
          {visible.map((a) => {
            const isActive = a.id === currentAssetId;
            const isLoading = a.id === loadingAssetId && loadingPhase !== "ready" && loadingPhase !== "idle";
            const canAssign = Boolean(a.publicUrl) && !isLoading;
            return (
              <li
                key={a.id}
                className={`pe-asset-list-item${isActive && !isLoading ? " pe-asset-list-item--active" : ""}${isLoading ? " pe-asset-list-item--loading" : ""}`}
                role="option"
                aria-selected={isActive && !isLoading}
                onFocus={() => preloadAsset(a)}
                onMouseEnter={() => preloadAsset(a)}
              >
                <PreviewThumb url={a.previewImage?.publicUrl ?? null} />
                <span className="pe-asset-list-key" title={a.key}>{a.metadata?.name ?? a.key}</span>
                {isLoading ? (
                  <span className="pe-asset-list-loading" role="status">
                    <RefreshCw size={12} strokeWidth={2} />
                    {t("assetPanel.loading")}
                  </span>
                ) : isActive ? (
                  <span className="pe-asset-list-assigned">{t("assetPanel.assigned")}</span>
                ) : (
                  <EditorIconButton
                    aria-label={t("assetPanel.assignNamed", { name: a.metadata?.name ?? a.key })}
                    className="pe-asset-list-assign"
                    disabled={!canAssign}
                    tooltip={a.publicUrl ? t("assetPanel.assignModel") : t("assetPanel.assetHasNoPublicUrl")}
                    onClick={() => onAssign(a)}
                  >
                    <Check size={14} strokeWidth={2} />
                  </EditorIconButton>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {hasMore && (
        <EditorIconButton
          className="pe-asset-list-more"
          aria-label={t("assetPanel.loadMoreAssets", { count: filtered.length - visibleCount })}
          tooltip={t("assetPanel.loadMoreAssets", { count: filtered.length - visibleCount })}
          onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
        >
          <ChevronDown size={14} strokeWidth={2} />
        </EditorIconButton>
      )}
    </div>
  );
}

export function AssetPanel({ adminApiKey }) {
  const { t } = useTranslation("editor");
  const draftModelAssetId = useProductEditorStore((s) => s.draftConfig.modelAssetId);
  const activeModelStatus = useProductEditorStore((s) => s.activeModelStatus);
  const selectModelAsset = useProductEditorStore((s) => s.selectModelAsset);

  const [assets, setAssets] = useState([]);
  const [capabilities, setCapabilities] = useState(null);
  const [loadState, setLoadState] = useState({
    assets: "loading",
    assetsError: null,
    capabilities: "loading",
    capabilitiesError: null,
    retryNonce: 0,
  });
  const [upload, setUpload] = useState({ file: null, phase: "idle", progress: 0, asset: null, error: null });
  const controllerRef = useRef(null);

  const handleFileSelected = useCallback((file) => {
    setUpload((u) => ({ ...u, file, phase: "idle", progress: 0, asset: null, error: null }));
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    loadAdminAssetsPage(adminApiKey, { kind: "MODEL", limit: 100, signal: ctrl.signal })
      .then((page) => {
        setAssets(page.data.filter((a) => a.key.startsWith("models/")));
        setLoadState((state) => ({ ...state, assets: "ready", assetsError: null }));
      })
      .catch((error) => {
        if (error.name !== "AbortError") {
          setLoadState((state) => ({ ...state, assets: "error", assetsError: formatErrorMessage(t, error) }));
        }
      });
    loadUploadCapabilities(adminApiKey, { signal: ctrl.signal })
      .then((data) => {
        setCapabilities(data);
        setLoadState((state) => ({ ...state, capabilities: "ready", capabilitiesError: null }));
      })
      .catch((error) => {
        if (error.name !== "AbortError") {
          setLoadState((state) => ({ ...state, capabilities: "error", capabilitiesError: formatErrorMessage(t, error) }));
        }
      });
    return () => ctrl.abort();
  }, [adminApiKey, loadState.retryNonce, t]);

  const suggestedKey = useMemo(() => {
    if (!upload.file) return "";
    const ext = getExt(upload.file.name);
    const stem = sanitizeStem(upload.file.name);
    return stem ? `models/${stem}${ext}` : "";
  }, [upload.file]);

  const uploadError = useMemo(() => {
    if (!upload.file) return null;
    if (!suggestedKey) return t("assetPanel.errors.invalidFileName");
    const ext = getExt(suggestedKey);
    if (![".glb", ".gltf"].includes(ext)) return t("assetPanel.errors.mustBeGlbOrGltf");
    if (loadState.capabilities === "loading") return t("assetPanel.errors.uploadLimitsLoading");
    if (loadState.capabilities === "error") return t("assetPanel.errors.uploadSupportUnchecked");
    if (capabilities && capabilities.directUpload === false) return t("assetPanel.errors.directUploadUnavailable");
    if (capabilities?.maxBytesByKind?.MODEL && upload.file.size > capabilities.maxBytesByKind.MODEL) {
      return t("assetPanel.errors.exceedsSizeLimit");
    }
    return null;
  }, [upload.file, suggestedKey, capabilities, loadState.capabilities, t]);

  const busy = ["creating", "uploading", "validating"].includes(upload.phase);
  const assetsLoading = loadState.assets === "loading";
  const capabilitiesLoading = loadState.capabilities === "loading";

  function retryDataLoad() {
    setLoadState((state) => ({
      assets: "loading",
      assetsError: null,
      capabilities: "loading",
      capabilitiesError: null,
      retryNonce: state.retryNonce + 1,
    }));
    setCapabilities(null);
  }

  async function doUpload() {
    if (uploadError || !upload.file) return;
    const file = upload.file;
    const ctrl = new AbortController();
    controllerRef.current = ctrl;
    setUpload((u) => ({ ...u, phase: "creating", progress: 0, asset: null, error: null }));
    try {
      const prepared = await createUpload({
        key: suggestedKey,
        kind: "MODEL",
        filename: file.name,
        declaredSizeBytes: file.size,
        declaredContentType: resolveContentType(file, getExt(suggestedKey)),
        name: sanitizeStem(file.name),
      }, adminApiKey);
      setUpload((u) => ({ ...u, phase: "uploading", progress: 0, asset: prepared.asset }));
      await uploadAssetFile(prepared.upload, file, {
        signal: ctrl.signal,
        onProgress: (p) => setUpload((u) => ({ ...u, progress: p })),
      });
      setUpload((u) => ({ ...u, phase: "validating", progress: 100 }));
      const completed = await completeUpload(prepared.asset.id, adminApiKey);
      setAssets((prev) => upsert(prev, completed));
      if (completed.status === "READY") {
        selectModelAsset(completed);
      }
      setUpload((u) => ({ ...u, phase: completed.status === "READY" ? "ready" : "invalid", progress: 100, asset: completed, error: null }));
    } catch (err) {
      if (err.name !== "AbortError") setUpload((u) => ({ ...u, phase: "failed", error: err }));
    } finally {
      controllerRef.current = null;
    }
  }

  async function doCancel() {
    controllerRef.current?.abort();
    const asset = upload.asset;
    if (!asset) {
      setUpload((u) => ({ ...u, phase: "cancelled" }));
      return;
    }
    try {
      const cancelled = await cancelUpload(asset.id, adminApiKey);
      setAssets((prev) => upsert(prev, cancelled));
      setUpload((u) => ({ ...u, phase: "cancelled", asset: cancelled, progress: 0, error: null }));
    } catch (err) {
      setUpload((u) => ({ ...u, phase: "failed", error: err }));
    }
  }

  function handleAssign(asset) {
    selectModelAsset(asset);
  }

  const currentAsset = assets.find((a) => a.id === draftModelAssetId);
  const readyAssets = assets.filter((a) => a.status === "READY");

  return (
    <div className="pe-panel pe-asset-panel">
      <EditorSection className="pe-editor-section--flush">
        <EditorSectionHeader meta={currentAsset ? t("assetPanel.selected") : t("assetPanel.required")}>{t("assetPanel.model")}</EditorSectionHeader>

      {currentAsset && (
        <div className="pe-asset-current">
          {currentAsset.previewImage?.publicUrl && (
            <div>
              <PreviewThumb url={currentAsset.previewImage.publicUrl} size={40} />
            </div>
          )}
          <code className="pe-asset-key">{currentAsset.key}</code>
          {activeModelStatus.assetId === currentAsset.id && !["idle", "ready"].includes(activeModelStatus.status) && (
            <span className="pe-asset-current-status" role="status">{t("assetPanel.loadingModelEllipsis")}</span>
          )}
        </div>
      )}
      {!currentAsset && <p className="pe-muted">{t("assetPanel.noModelSelected")}</p>}
      <div className="pe-asset-upload">
        {capabilitiesLoading && (
          <p className="pe-asset-inline-status" role="status">{t("assetPanel.checkingUploadLimits")}</p>
        )}
        {loadState.capabilities === "error" && (
          <div className="pe-asset-inline-error" role="alert">
            <span>{loadState.capabilitiesError}</span>
            <EditorIconButton aria-label={t("assetPanel.retryUploadSupportCheck")} tooltip={t("assetPanel.retryUploadSupportCheck")} onClick={retryDataLoad}>
              <RefreshCw size={14} strokeWidth={2} />
            </EditorIconButton>
          </div>
        )}
        {upload.file ? (
          <div className="pe-dropzone-picked">
            <span className="pe-dropzone-filename">{upload.file.name}</span>
            <EditorIconButton
              className="pe-dropzone-clear"
              aria-label={t("assetPanel.clearFile")}
              tooltip={t("assetPanel.clearFile")}
              onClick={() => setUpload((u) => ({ ...u, file: null, phase: "idle", error: null }))}
            >
              <X size={14} strokeWidth={2} />
            </EditorIconButton>
          </div>
        ) : (
          <DropZone disabled={busy || capabilitiesLoading || loadState.capabilities === "error"} onFile={handleFileSelected} />
        )}
        {suggestedKey && <p className="pe-hint">{t("assetPanel.keyLabel")}: <code>{suggestedKey}</code></p>}
        {uploadError && <p className="pe-error" role="alert">{uploadError}</p>}
        <div className="pe-row">
          <button type="button" disabled={busy || !upload.file || Boolean(uploadError)} onClick={doUpload}>
            {busy ? t("assetPanel.uploading") : t("assetPanel.uploadAndSelect")}
          </button>
          {(upload.phase === "creating" || upload.phase === "uploading") && (
            <EditorIconButton aria-label={t("assetPanel.cancelUpload")} tooltip={t("assetPanel.cancelUpload")} tone="danger" onClick={doCancel}>
              <X size={14} strokeWidth={2} />
            </EditorIconButton>
          )}
        </div>
        {busy && <progress max="100" value={upload.progress} />}
        {upload.phase === "ready" && <p className="pe-success">{t("assetPanel.modelUploadedAndSelected")}</p>}
        {upload.phase === "invalid" && <p className="pe-error" role="alert">{t("assetPanel.validationFailed")}</p>}
        {upload.phase === "cancelled" && <p className="pe-muted">{t("assetPanel.uploadCancelled")}</p>}
        {upload.error && <AdminError error={upload.error} />}
      </div>
      </EditorSection>

      <EditorSection>
        <EditorSectionHeader meta={assetsLoading ? t("assetPanel.loading") : t("assetPanel.readyCount", { count: readyAssets.length })}>{t("assetPanel.library")}</EditorSectionHeader>
      <AssetSearchList
        assets={readyAssets}
        currentAssetId={draftModelAssetId}
        error={loadState.assetsError}
        loading={assetsLoading}
        loadingAssetId={activeModelStatus.assetId}
        loadingPhase={activeModelStatus.status}
        onAssign={handleAssign}
        onRetry={retryDataLoad}
      />
      </EditorSection>
    </div>
  );
}

function formatErrorMessage(t, error) {
  return error?.message || t("assetPanel.errors.couldNotLoadData");
}

function getExt(filename) {
  const i = filename?.lastIndexOf(".") ?? -1;
  return i >= 0 ? filename.slice(i).toLowerCase() : "";
}

function sanitizeStem(filename) {
  const dot = filename?.lastIndexOf(".");
  const name = dot > 0 ? filename.slice(0, dot) : (filename ?? "");
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function resolveContentType(file, ext) {
  if (ext === ".glb") return "model/gltf-binary";
  if (ext === ".gltf") return "model/gltf+json";
  return file.type || "application/octet-stream";
}

function upsert(list, item) {
  return list.some((a) => a.id === item.id)
    ? list.map((a) => (a.id === item.id ? item : a))
    : [item, ...list];
}
