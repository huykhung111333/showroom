import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Search, Upload } from "lucide-react";
import { AssetPickerShell } from "../primitives/AssetPickerShell";
import {
  completeUpload,
  createUpload,
  loadAdminAssetsPage,
  loadUploadCapabilities,
  uploadAssetFile,
} from "../adminApi";
import { buildAssetStorageKey, fileExtension, resolveContentType, sanitizeAssetStem } from "../assetUploadHelpers";

const ROOM_TAG = "PRODUCT_EXPERIENCE_ROOM";
const PAGE_SIZE = 20;

export function ExperienceRoomPicker({ adminApiKey, onClose, onManageLibrary, onSelect, open, selectedAssetId }) {
  const { t } = useTranslation("editor");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState({ loading: false, error: null, data: [], total: 0, offset: 0 });
  const [capabilities, setCapabilities] = useState(null);
  const [upload, setUpload] = useState({ file: null, error: null, phase: "idle", progress: 0 });
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setPage((current) => ({ ...current, loading: true, error: null, offset: 0 }));
      loadAdminAssetsPage(adminApiKey, {
        kind: "MODEL",
        status: "READY",
        tags: [ROOM_TAG],
        q: query,
        limit: PAGE_SIZE,
        offset: 0,
        signal: controller.signal,
      }).then((result) => {
        setPage({ loading: false, error: null, data: result.data, total: result.total, offset: result.offset });
      }).catch((error) => {
        if (error.name !== "AbortError") setPage((current) => ({ ...current, loading: false, error }));
      });
    }, 200);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [adminApiKey, open, query]);

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    loadUploadCapabilities(adminApiKey, { signal: controller.signal })
      .then(setCapabilities)
      .catch(() => setCapabilities({ directUpload: false }));
    return () => controller.abort();
  }, [adminApiKey, open]);

  const canUpload = capabilities?.directUpload === true && upload.phase !== "uploading" && upload.phase !== "validating";
  const pageEnd = Math.min(page.offset + PAGE_SIZE, page.total);
  const acceptsRoomFile = useMemo(() => ".glb,.gltf", []);

  async function loadOffset(offset) {
    setPage((current) => ({ ...current, loading: true, error: null }));
    try {
      const result = await loadAdminAssetsPage(adminApiKey, {
        kind: "MODEL", status: "READY", tags: [ROOM_TAG], q: query, limit: PAGE_SIZE, offset,
      });
      setPage({ loading: false, error: null, data: result.data, total: result.total, offset: result.offset });
    } catch (error) {
      setPage((current) => ({ ...current, loading: false, error }));
    }
  }

  function selectFile(file) {
    const ext = fileExtension(file?.name);
    if (!file || ![".glb", ".gltf"].includes(ext)) {
      setUpload({ file: null, phase: "idle", progress: 0, error: new Error(t("settingsPanel.roomUploadInvalid")) });
      return;
    }
    setUpload({ file, phase: "idle", progress: 0, error: null });
  }

  async function uploadRoom() {
    const file = upload.file;
    if (!file || !canUpload) return;
    const key = buildAssetStorageKey("MODEL", file.name);
    const controller = new AbortController();
    try {
      setUpload((current) => ({ ...current, phase: "uploading", progress: 0, error: null }));
      const prepared = await createUpload({
        key,
        kind: "MODEL",
        filename: file.name,
        declaredSizeBytes: file.size,
        declaredContentType: resolveContentType(file, fileExtension(file.name)),
        name: sanitizeAssetStem(file.name),
        tags: [ROOM_TAG],
      }, adminApiKey);
      await uploadAssetFile(prepared.upload, file, {
        signal: controller.signal,
        onProgress: (progress) => setUpload((current) => ({ ...current, progress })),
      });
      setUpload((current) => ({ ...current, phase: "validating", progress: 100 }));
      const asset = await completeUpload(prepared.asset.id, adminApiKey);
      if (asset.status !== "READY") throw new Error(t("settingsPanel.roomUploadNotReady"));
      onSelect(asset);
      onClose();
    } catch (error) {
      setUpload((current) => ({ ...current, phase: "failed", error }));
    }
  }

  return (
    <AssetPickerShell open={open} onClose={onClose} title={t("settingsPanel.roomPickerTitle")}>
      <div className="admin-asset-picker-shell__toolbar">
        <label className="admin-search-field">
          <Search aria-hidden="true" size={16} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("settingsPanel.roomSearch")} type="search" />
        </label>
        <button className="admin-assets-button" onClick={onManageLibrary} type="button">
          {t("settingsPanel.manageRooms")}
        </button>
      </div>

      <div className="admin-asset-picker-shell__upload">
        <input ref={inputRef} accept={acceptsRoomFile} hidden onChange={(event) => selectFile(event.target.files?.[0])} type="file" />
        <button className="admin-assets-button" disabled={!canUpload} onClick={() => inputRef.current?.click()} type="button">
          <Upload aria-hidden="true" size={15} /> {t("settingsPanel.uploadRoom")}
        </button>
        {upload.file && <span>{upload.file.name}</span>}
        {upload.file && <button className="admin-assets-button admin-assets-button--primary" disabled={!canUpload} onClick={uploadRoom} type="button">{t("settingsPanel.uploadAndUse")}</button>}
        {upload.phase === "uploading" && <progress max="100" value={upload.progress} />}
        {upload.error && <p className="admin-error" role="alert">{upload.error.message}</p>}
      </div>

      {page.error && <p className="admin-error" role="alert">{t("settingsPanel.roomLoadFailed")}</p>}
      {page.loading && <p className="admin-muted">{t("settingsPanel.rooms.loading")}</p>}
      {!page.loading && page.data.length === 0 && <p className="admin-muted">{t("settingsPanel.rooms.empty")}</p>}
      <div className="admin-asset-picker-shell__results" role="list">
        {page.data.map((asset) => (
          <button
            aria-pressed={asset.id === selectedAssetId}
            className={`admin-asset-picker-shell__result${asset.id === selectedAssetId ? " is-selected" : ""}`}
            key={asset.id}
            onClick={() => { onSelect(asset); onClose(); }}
            role="listitem"
            type="button"
          >
            {asset.previewImage?.publicUrl ? <img alt="" src={asset.previewImage.publicUrl} /> : <span aria-hidden="true">GLB</span>}
            <span><strong>{asset.name ?? asset.metadata?.name ?? asset.key}</strong><small>{asset.key}</small></span>
          </button>
        ))}
      </div>
      {page.total > PAGE_SIZE && (
        <div className="admin-asset-picker-shell__pagination">
          <button className="admin-assets-button" disabled={page.loading || page.offset === 0} onClick={() => loadOffset(Math.max(0, page.offset - PAGE_SIZE))} type="button">{t("settingsPanel.rooms.previous")}</button>
          <span>{page.offset + 1}–{pageEnd} / {page.total}</span>
          <button className="admin-assets-button" disabled={page.loading || pageEnd >= page.total} onClick={() => loadOffset(page.offset + PAGE_SIZE)} type="button">{t("settingsPanel.rooms.next")}</button>
        </div>
      )}
    </AssetPickerShell>
  );
}
