import { useMemo, useRef, useState } from "react";
import { ConfirmDialog } from "../../admin/AdminCommon";
import {
  Box,
  Copy,
  Eye,
  EyeOff,
  Focus,
  HardDriveUpload,
  Library,
  Lock,
  MousePointerClick,
  Plus,
  Search,
  Trash2,
  Unlock,
} from "lucide-react";

function productAssetState(product) {
  if (product.modelAsset?.status === "READY") return { ready: true, label: "READY" };
  return { ready: false, label: product.modelAsset?.status ?? "NO READY ASSET" };
}

const SORT_LABELS = {
  added: "Added",
  name: "Name A–Z",
  interactive: "Interactive first",
  locked: "Locked first",
};

function sortedPlacements(placements, sort, lockedPlacementIds) {
  if (sort === "added") return placements;
  const copy = [...placements];
  if (sort === "name") {
    copy.sort((a, b) => {
      const na = (a.product?.name ?? a.instanceLabel ?? "").toLowerCase();
      const nb = (b.product?.name ?? b.instanceLabel ?? "").toLowerCase();
      return na < nb ? -1 : na > nb ? 1 : 0;
    });
  } else if (sort === "interactive") {
    copy.sort((a, b) => {
      const ai = a.isInteractive !== false ? 0 : 1;
      const bi = b.isInteractive !== false ? 0 : 1;
      return ai - bi;
    });
  } else if (sort === "locked") {
    copy.sort((a, b) => {
      const al = lockedPlacementIds?.has(a.id) ? 0 : 1;
      const bl = lockedPlacementIds?.has(b.id) ? 0 : 1;
      return al - bl;
    });
  }
  return copy;
}

export function ProductPanel({
  products,
  placements,
  localProducts,
  selectedPlacementId,
  selectedSpawn,
  selectedRoom,
  hiddenPlacementIds,
  lockedPlacementIds,
  placementSort,
  onAddProduct,
  onSelect,
  onSelectSpawn,
  onSelectRoom,
  onToggleVisibility,
  onLock,
  onUnlock,
  onDuplicate,
  onDelete,
  onRemoveAll,
  onSetPlacementSort,
  onDropGlb,
  onPlaceLocalProduct,
  onRemoveLocalProduct,
}) {
  const [tab, setTab] = useState("scene");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("ALL");
  const [showRemoveAllConfirm, setShowRemoveAllConfirm] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [dropError, setDropError] = useState(null);
  const fileInputRef = useRef(null);
  const normalizedQuery = query.trim().toLowerCase();

  function handleDragOver(event) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setIsDragOver(true);
  }

  function handleDragLeave() {
    setIsDragOver(false);
  }

  async function handleDrop(event) {
    event.preventDefault();
    setIsDragOver(false);
    setDropError(null);
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    try {
      await onDropGlb?.(file);
    } catch (err) {
      setDropError(err.message ?? String(err));
    }
  }

  async function handleFileInput(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = "";
    setDropError(null);
    try {
      await onDropGlb?.(file);
    } catch (err) {
      setDropError(err.message ?? String(err));
    }
  }

  const filteredPlacements = useMemo(() => {
    const filtered = placements.filter((placement) =>
      `${placement.instanceLabel} ${placement.product?.name ?? ""}`.toLowerCase().includes(normalizedQuery));
    return sortedPlacements(filtered, placementSort ?? "added", lockedPlacementIds);
  }, [placements, normalizedQuery, placementSort, lockedPlacementIds]);
  const filteredProducts = useMemo(
    () => products.filter((product) =>
      (status === "ALL" || product.status === status)
      && product.name.toLowerCase().includes(normalizedQuery)),
    [products, normalizedQuery, status],
  );

  return (
    <div className="v2-panel">
      <div className="v2-panel-tabs">
        <button type="button" className={tab === "scene" ? "active" : ""} onClick={() => setTab("scene")}>
          <Box size={14} /> Scene
        </button>
        <button type="button" className={tab === "products" ? "active" : ""} onClick={() => setTab("products")}>
          <Library size={14} /> Products
        </button>
      </div>

      <label className="v2-panel-search">
        <Search size={14} />
        <input
          type="search"
          aria-label={`Search ${tab}`}
          placeholder={`Search ${tab}...`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>

      {tab === "scene" ? (
        <div className="v2-outliner">
          <button
            type="button"
            className={`v2-tree-row v2-tree-row--root${selectedRoom ? " selected" : ""}`}
            onClick={onSelectRoom}
          >
            <Box size={14} /><span>Room</span>
          </button>
          <div
            className={`v2-tree-row v2-tree-row--root${selectedSpawn ? " selected" : ""}`}
            role="button"
            tabIndex={0}
            onClick={onSelectSpawn}
            onKeyDown={(e) => e.key === "Enter" && onSelectSpawn?.()}
          >
            <Focus size={14} /><span>Spawn Point</span>
          </div>
          <div className="v2-tree-heading">
            <span>Products ({placements.length})</span>
            <select
              className="v2-sort-select"
              aria-label="Sort placements"
              value={placementSort ?? "added"}
              onChange={(e) => onSetPlacementSort?.(e.target.value)}
            >
              {Object.entries(SORT_LABELS).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
            {placements.length > 0 && onRemoveAll && (
              <button
                type="button"
                className="v2-tree-heading-action"
                title="Remove all products"
                onClick={() => setShowRemoveAllConfirm(true)}
              >
                Remove all
              </button>
            )}
          </div>
          {showRemoveAllConfirm && (
            <ConfirmDialog
              title={`Remove all ${placements.length} product${placements.length === 1 ? "" : "s"}?`}
              description="You can undo this before saving."
              confirmLabel="Remove all"
              confirmVariant="danger"
              onConfirm={() => { setShowRemoveAllConfirm(false); onRemoveAll(); }}
              onCancel={() => setShowRemoveAllConfirm(false)}
            />
          )}
          {filteredPlacements.length === 0 && <p className="v2-panel-msg">No placements match.</p>}
          {filteredPlacements.map((placement) => {
            const hidden = hiddenPlacementIds.includes(placement.id);
            const locked = lockedPlacementIds?.has(placement.id) ?? false;
            const asset = productAssetState(placement.product ?? {});
            return (
              <div
                key={placement.id}
                className={`v2-tree-row${selectedPlacementId === placement.id ? " selected" : ""}${locked ? " v2-tree-row--locked" : ""}`}
              >
                <button
                  type="button"
                  className="v2-tree-select"
                  disabled={locked}
                  title={locked ? "Locked placement" : placement.instanceLabel}
                  onClick={() => {
                    if (!locked) onSelect(placement.id);
                  }}
                >
                  <span>{placement.instanceLabel}</span>
                  <span className="v2-tree-meta">
                    {locked && (
                      <span className="v2-placement-badge v2-placement-badge--lock" title="Locked — transform disabled">
                        <Lock size={9} aria-hidden="true" /> Locked
                      </span>
                    )}
                    {placement.isInteractive !== false ? (
                      <span
                        className="v2-placement-badge v2-placement-badge--interactive"
                        title="Interactive — visitors can click this product to open its detail panel"
                      >
                        <MousePointerClick size={10} aria-hidden="true" />
                        Interactive
                      </span>
                    ) : (
                      <span className="v2-placement-badge v2-placement-badge--background" title="Background — not clickable by visitors">
                        Background
                      </span>
                    )}
                    {!asset.ready && <span className="v2-placement-badge v2-placement-badge--warn">{asset.label}</span>}
                  </span>
                </button>
                {onLock && onUnlock && (
                  <button
                    type="button"
                    aria-label={locked ? `Unlock ${placement.instanceLabel}` : `Lock ${placement.instanceLabel}`}
                    title={locked ? "Unlock placement" : "Lock placement (prevents transform)"}
                    onClick={() => locked ? onUnlock(placement.id) : onLock(placement.id)}
                  >
                    {locked ? <Lock size={13} /> : <Unlock size={13} />}
                  </button>
                )}
                <button type="button" aria-label={`${hidden ? "Show" : "Hide"} ${placement.instanceLabel}`} onClick={() => onToggleVisibility(placement.id)}>
                  {hidden ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
                <button type="button" aria-label={`Duplicate ${placement.instanceLabel}`} onClick={() => onDuplicate(placement.id)}><Copy size={13} /></button>
                <button type="button" aria-label={`Delete ${placement.instanceLabel}`} onClick={() => onDelete(placement.id)}><Trash2 size={13} /></button>
              </div>
            );
          })}
        </div>
      ) : (
        <>
          <label className="v2-library-filter">
            <span>Status</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="ALL">All</option>
              <option value="PUBLISHED">Published</option>
              <option value="DRAFT">Draft</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </label>
          <ul className="v2-product-list">
            {filteredProducts.map((product) => {
              const asset = productAssetState(product);
              return (
                <li key={product.id} className="v2-library-item">
                  <div className="v2-library-thumb">{product.name.slice(0, 1).toUpperCase()}</div>
                  <div className="v2-library-meta">
                    <strong>{product.name}</strong>
                    <span>{product.status} | {asset.label}</span>
                  </div>
                  <button
                    type="button"
                    className="v2-toolbar-btn"
                    disabled={!asset.ready}
                    title={asset.ready ? `Add ${product.name}` : `${product.name} needs a READY model asset`}
                    onClick={() => onAddProduct(product)}
                  >
                    <Plus size={13} /> Add
                  </button>
                </li>
              );
            })}
          </ul>

          {/* Imported files section */}
          <div className="v2-tree-heading" style={{ marginTop: "0.75rem" }}>
            <span>Imported files ({(localProducts ?? []).length})</span>
          </div>
          <div
            className={`v2-dropzone${isDragOver ? " v2-dropzone--over" : ""}`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            role="button"
            tabIndex={0}
            aria-label="Drop a .glb file here to import"
            onKeyDown={(e) => e.key === "Enter" && fileInputRef.current?.click()}
            onClick={() => fileInputRef.current?.click()}
          >
            <HardDriveUpload size={20} aria-hidden="true" />
            <span>Drop .glb file here</span>
            <span className="v2-dropzone-sub">or click to browse</span>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".glb"
            style={{ display: "none" }}
            onChange={handleFileInput}
          />
          {dropError && <p className="v2-panel-msg v2-panel-msg--error">{dropError}</p>}
          {(localProducts ?? []).map((lp) => (
            <div key={lp.id} className="v2-library-item v2-library-item--local">
              <div className="v2-library-thumb v2-library-thumb--local">
                {lp.name.slice(0, 1).toUpperCase()}
              </div>
              <div className="v2-library-meta">
                <strong>{lp.name}</strong>
                <span className="v2-placement-badge v2-placement-badge--warn">Local — not uploaded</span>
              </div>
              <button
                type="button"
                className="v2-toolbar-btn"
                title={`Place ${lp.name} in scene`}
                onClick={() => onPlaceLocalProduct?.(lp)}
              >
                <Plus size={13} /> Place
              </button>
              <button
                type="button"
                aria-label={`Remove imported file ${lp.name}`}
                title="Remove imported file"
                onClick={() => onRemoveLocalProduct?.(lp.id)}
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
