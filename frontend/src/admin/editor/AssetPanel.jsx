import { useMemo, useCallback, useEffect, useRef, useState } from "react";
import { Upload } from "lucide-react";
import {
  cancelUpload,
  completeUpload,
  createUpload,
  loadAdminAssets,
  loadUploadCapabilities,
  uploadAssetFile,
} from "../adminApi";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { AdminError } from "../AdminCommon";

function DropZone({ disabled, onFile }) {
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
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); inputRef.current?.click(); }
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
      aria-label="Drop model file or click to browse"
      aria-disabled={disabled}
    >
      <Upload size={22} className="pe-dropzone-icon" strokeWidth={1.5} />
      <p className="pe-dropzone-text">
        Drag &amp; drop <code>.glb</code> / <code>.gltf</code><br />
        or <span className="pe-dropzone-link">click to browse</span>
      </p>
      <input
        ref={inputRef}
        type="file"
        accept=".glb,.gltf"
        style={{ display: "none" }}
        disabled={disabled}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }}
      />
    </div>
  );
}

export function AssetPanel({ adminApiKey }) {
  const productId = useProductEditorStore((s) => s.productId);
  const draftModelAssetId = useProductEditorStore((s) => s.draftConfig.modelAssetId);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);

  const [assets, setAssets] = useState([]);
  const [capabilities, setCapabilities] = useState(null);
  const [upload, setUpload] = useState({ file: null, phase: "idle", progress: 0, asset: null, error: null });
  const [selectAssetId, setSelectAssetId] = useState("");
  const controllerRef = useRef(null);

  const handleFileSelected = useCallback((file) => {
    setUpload((u) => ({ ...u, file, phase: "idle", progress: 0, asset: null, error: null }));
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    loadAdminAssets(adminApiKey, { kind: "MODEL", signal: ctrl.signal })
      .then(setAssets)
      .catch(() => {});
    loadUploadCapabilities(adminApiKey, { signal: ctrl.signal })
      .then(setCapabilities)
      .catch(() => {});
    return () => ctrl.abort();
  }, [adminApiKey]);

  const suggestedKey = useMemo(() => {
    if (!upload.file || !productId) return "";
    const ext = getExt(upload.file.name);
    return `products/${productId}/models/model-v1${ext}`;
  }, [upload.file, productId]);

  const uploadError = useMemo(() => {
    if (!upload.file) return null;
    if (!suggestedKey) return "Product must be saved before uploading.";
    const ext = getExt(suggestedKey);
    if (![".glb", ".gltf"].includes(ext)) return "File must be .glb or .gltf";
    if (capabilities?.maxBytesByKind?.MODEL && upload.file.size > capabilities.maxBytesByKind.MODEL) {
      return "File exceeds configured size limit.";
    }
    return null;
  }, [upload.file, suggestedKey, capabilities]);

  const busy = ["creating", "uploading", "validating"].includes(upload.phase);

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
        updateConfig({ modelAssetId: completed.id, modelKey: completed.key, modelUrl: completed.publicUrl ?? null });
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
    if (!asset) { setUpload((u) => ({ ...u, phase: "cancelled" })); return; }
    try {
      const cancelled = await cancelUpload(asset.id, adminApiKey);
      setAssets((prev) => upsert(prev, cancelled));
      setUpload((u) => ({ ...u, phase: "cancelled", asset: cancelled, progress: 0, error: null }));
    } catch (err) {
      setUpload((u) => ({ ...u, phase: "failed", error: err }));
    }
  }

  function assignExistingAsset() {
    if (!selectAssetId) return;
    const asset = assets.find((a) => a.id === selectAssetId);
    if (!asset) return;
    updateConfig({ modelAssetId: asset.id, modelKey: asset.key, modelUrl: asset.publicUrl ?? null });
    setSelectAssetId("");
  }

  const currentAsset = assets.find((a) => a.id === draftModelAssetId);

  return (
    <div className="pe-panel">
      <h3 className="pe-panel-title">3D Model</h3>

      {currentAsset && (
        <div className="pe-asset-current">
          <span className="pe-asset-badge pe-asset-badge--ready">READY</span>
          <code className="pe-asset-key">{currentAsset.key}</code>
        </div>
      )}

      <div className="pe-asset-upload">
        {upload.file ? (
          <div className="pe-dropzone-picked">
            <span className="pe-dropzone-filename">{upload.file.name}</span>
            <button
              type="button"
              className="pe-dropzone-clear"
              aria-label="Clear file"
              onClick={() => setUpload((u) => ({ ...u, file: null, phase: "idle", error: null }))}
            >✕</button>
          </div>
        ) : (
          <DropZone disabled={busy} onFile={handleFileSelected} />
        )}
        {suggestedKey && <p className="pe-hint">Key: <code>{suggestedKey}</code></p>}
        {uploadError && <p className="pe-error" role="alert">{uploadError}</p>}
        <div className="pe-row">
          <button type="button" disabled={busy || !upload.file || Boolean(uploadError)} onClick={doUpload}>
            {busy ? "Uploading…" : "Upload and select"}
          </button>
          {(upload.phase === "creating" || upload.phase === "uploading") && (
            <button type="button" onClick={doCancel}>Cancel</button>
          )}
        </div>
        {busy && <progress max="100" value={upload.progress} />}
        {upload.phase === "ready" && <p className="pe-success">Model uploaded and selected.</p>}
        {upload.phase === "invalid" && <p className="pe-error" role="alert">Upload completed but validation failed.</p>}
        {upload.phase === "cancelled" && <p className="pe-muted">Upload cancelled.</p>}
        {upload.error && <AdminError error={upload.error} />}
      </div>

      {assets.filter((a) => a.status === "READY").length > 0 && (
        <div className="pe-asset-select">
          <label className="pe-label">
            <span>Or select existing READY asset</span>
            <select value={selectAssetId} onChange={(e) => setSelectAssetId(e.target.value)}>
              <option value="">Choose…</option>
              {assets.filter((a) => a.status === "READY").map((a) => (
                <option key={a.id} value={a.id}>{a.key}</option>
              ))}
            </select>
          </label>
          <button type="button" disabled={!selectAssetId} onClick={assignExistingAsset}>Assign</button>
        </div>
      )}
    </div>
  );
}

function getExt(filename) {
  const i = filename?.lastIndexOf(".") ?? -1;
  return i >= 0 ? filename.slice(i).toLowerCase() : "";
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
