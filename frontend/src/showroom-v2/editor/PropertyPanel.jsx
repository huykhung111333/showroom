import { ArrowDownToLine, Copy, MapPin, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { hasChanged } from "./placementBaseline.js";
import { loadAdminAssets } from "../../admin/adminApi";
import {
  DEFAULT_WALK_SPEED,
  MAX_WALK_SPEED,
  MIN_WALK_SPEED,
  getInfiniteStudioConfig,
  getRoomDimensions,
  getWalkSpeed,
} from "../roomGeometry";

// ─── Primitive inputs ─────────────────────────────────────────────────────────

function formatNumber(value, step) {
  return Number(value).toFixed(step >= 1 ? 1 : 3);
}

function NumberInput({ label, labelPosition = "end", value, onChange, step = 0.01, min, max }) {
  const [draft, setDraft] = useState(() => formatNumber(value, step));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setDraft(formatNumber(value, step));
  }, [value, step]);

  return (
    <label className="v2-prop-input">
      {label && labelPosition === "start" ? <span className="v2-prop-label v2-prop-label--inline">{label}</span> : null}
      <input
        type="number"
        step={step}
        min={min}
        max={max}
        value={draft}
        onFocus={() => { focusedRef.current = true; }}
        onChange={(event) => {
          const raw = event.target.value;
          setDraft(raw);
          const next = Number(raw);
          if (
            Number.isFinite(next)
            && (min === undefined || next >= min)
            && (max === undefined || next <= max)
          ) onChange(next);
        }}
        onBlur={() => {
          focusedRef.current = false;
          setDraft(formatNumber(value, step));
        }}
      />
      {label && labelPosition === "end" ? <span className="v2-prop-label v2-prop-label--inline v2-prop-label--unit">{label}</span> : null}
    </label>
  );
}

function Vec3Row({ value, onChange, step, min }) {
  return (
    <div className="v2-vec3-grid">
      {["X", "Y", "Z"].map((axis, index) => (
        <NumberInput
          key={axis}
          label={axis}
          labelPosition="start"
          value={value[index]}
          step={step}
          min={min}
          onChange={(nextValue) => {
            const next = [...value];
            next[index] = nextValue;
            onChange(next);
          }}
        />
      ))}
    </div>
  );
}

function ColorInput({ label, value, onChange }) {
  return (
    <label className="v2-prop-field v2-color-field">
      <span>{label}</span>
      <div className="v2-color-wrap">
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <input
          type="text"
          value={value}
          maxLength={7}
          onChange={(e) => {
            const v = e.target.value;
            if (/^#[0-9a-fA-F]{0,6}$/.test(v)) onChange(v);
          }}
        />
      </div>
    </label>
  );
}

const toDegrees = (radians) => radians * (180 / Math.PI);
const toRadians = (degrees) => degrees * (Math.PI / 180);

function Section({ title, action, children, collapsible = false, initialOpen = true }) {
  const [open, setOpen] = useState(initialOpen);
  const isOpen = !collapsible || open;
  return (
    <section className={`v2-inspector-section${collapsible ? " v2-inspector-section--collapsible" : ""}`}>
      <header
        onClick={collapsible ? () => setOpen((o) => !o) : undefined}
        role={collapsible ? "button" : undefined}
        aria-expanded={collapsible ? isOpen : undefined}
        tabIndex={collapsible ? 0 : undefined}
        onKeyDown={collapsible ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen((o) => !o); } } : undefined}
      >
        <h3>{title}</h3>
        {action && !collapsible && action}
        {collapsible && (
          <span className={`v2-section-chevron${isOpen ? " v2-section-chevron--open" : ""}`} aria-hidden="true">›</span>
        )}
      </header>
      {isOpen && children}
    </section>
  );
}

// ─── Out-of-bounds helpers ────────────────────────────────────────────────────

function isOutOfBounds(position, roomConfig, spaceType) {
  if (!position || !Array.isArray(position)) return false;
  const [px, , pz] = position;
  if (spaceType === "INFINITE_STUDIO") {
    const cfg = getInfiniteStudioConfig(roomConfig);
    const r = cfg.workspaceRadius;
    return Math.abs(px) > r || Math.abs(pz) > r;
  }
  const dims = getRoomDimensions(roomConfig);
  const hw = dims.width / 2;
  const hd = dims.depth / 2;
  return Math.abs(px) > hw || Math.abs(pz) > hd;
}

const PLAYER_EYE_HEIGHT = 1.7;

// ─── Yaw / direction helpers ──────────────────────────────────────────────────

function yawFromDirection(dir) {
  const [dx, , dz] = dir;
  return toDegrees(Math.atan2(-dx, -dz));
}

function directionFromYaw(degrees) {
  const r = toRadians(degrees);
  return [-Math.sin(r), 0, -Math.cos(r)];
}

// ─── Room Settings (no placement selected) ────────────────────────────────────

function InfiniteStudioSettings({ roomConfig, onUpdate }) {
  const cfg = getInfiniteStudioConfig(roomConfig);
  return (
    <>
      <div className="v2-prop-group">
        <span>Workspace radius (m)</span>
        <NumberInput label="m" value={cfg.workspaceRadius} step={5} min={10} max={500} onChange={(v) => onUpdate("workspaceRadius", v)} />
      </div>
      <div className="v2-prop-group">
        <span>Visitor radius (m)</span>
        <NumberInput label="m" value={cfg.visitorRadius} step={5} min={5} max={200} onChange={(v) => onUpdate("visitorRadius", v)} />
      </div>
      <ColorInput label="Floor color" value={cfg.floorColor} onChange={(v) => onUpdate("floorColor", v)} />
      <ColorInput label="Background color" value={cfg.backgroundColor} onChange={(v) => onUpdate("backgroundColor", v)} />
      <div className="v2-prop-group">
        <span>Fog distance (m)</span>
        <NumberInput label="m" value={cfg.fogDistance} step={5} min={10} max={500} onChange={(v) => onUpdate("fogDistance", v)} />
      </div>
    </>
  );
}

function BoundedRoomSettings({ roomConfig, onUpdate }) {
  const dims = getRoomDimensions(roomConfig);
  const cfg = roomConfig ?? {};
  return (
    <>
      <div className="v2-prop-group">
        <span>Width (m)</span>
        <NumberInput label="m" value={dims.width} step={0.5} min={2} max={200} onChange={(v) => onUpdate("width", v)} />
      </div>
      <div className="v2-prop-group">
        <span>Depth (m)</span>
        <NumberInput label="m" value={dims.depth} step={0.5} min={2} max={200} onChange={(v) => onUpdate("depth", v)} />
      </div>
      <div className="v2-prop-group">
        <span>Height (m)</span>
        <NumberInput label="m" value={dims.height} step={0.5} min={2} max={50} onChange={(v) => onUpdate("height", v)} />
      </div>
      <ColorInput label="Floor color" value={dims.floorColor} onChange={(v) => onUpdate("floorColor", v)} />
      <ColorInput label="Wall color" value={dims.wallColor} onChange={(v) => onUpdate("wallColor", v)} />
      <label className="v2-toggle-field">
        <input type="checkbox" checked={cfg.introAnimation ?? false} onChange={(e) => onUpdate("introAnimation", e.target.checked)} />
        <span>Intro animation</span>
      </label>
      <label className="v2-toggle-field">
        <input type="checkbox" checked={cfg.collisionDefault ?? true} onChange={(e) => onUpdate("collisionDefault", e.target.checked)} />
        <span>Collision on by default</span>
      </label>
    </>
  );
}

// ─── Spawn Inspector ──────────────────────────────────────────────────────────

function WalkSpeedSettings({ roomConfig, onUpdate }) {
  const walkSpeed = getWalkSpeed(roomConfig);

  return (
    <div className="v2-prop-group">
      <span>Walk speed (m/s)</span>
      <input
        type="range"
        aria-label="Walk speed"
        min={MIN_WALK_SPEED}
        max={MAX_WALK_SPEED}
        step={0.5}
        value={walkSpeed}
        onChange={(event) => onUpdate("walkSpeed", Number(event.target.value))}
      />
      <NumberInput
        label="m/s"
        value={walkSpeed}
        step={0.5}
        min={MIN_WALK_SPEED}
        max={MAX_WALK_SPEED}
        onChange={(value) => onUpdate("walkSpeed", value)}
      />
      <button
        type="button"
        className="v2-toolbar-btn"
        onClick={() => onUpdate("walkSpeed", DEFAULT_WALK_SPEED)}
      >
        Reset to default
      </button>
    </div>
  );
}

function SpawnInspector({ showroom, onUpdateSpawnPoint, onSelectSpawnInScene, onSetFromCamera, onResetSpawn }) {
  const roomConfig = showroom.roomConfig ?? {};
  const spawnPoint = roomConfig.spawnPoint;
  const position = spawnPoint?.position ?? [0, PLAYER_EYE_HEIGHT, 8];
  const direction = spawnPoint?.direction ?? [0, 0, -1];
  const yaw = yawFromDirection(direction);

  const outOfBounds = isOutOfBounds(position, roomConfig, showroom.spaceType);

  return (
    <div>
      <div className="v2-prop-group">
        <span>Position (m)</span>
        <Vec3Row
          value={position}
          step={0.1}
          onChange={(v) => onUpdateSpawnPoint({ position: v, direction })}
        />
      </div>
      <div className="v2-prop-group">
        <span>Yaw (deg, Y-up)</span>
        <NumberInput
          label="°"
          value={yaw}
          step={1}
          onChange={(deg) => onUpdateSpawnPoint({ position, direction: directionFromYaw(deg) })}
        />
      </div>
      {outOfBounds && (
        <p className="v2-panel-warning">⚠ Spawn point is outside room bounds</p>
      )}
      <div className="v2-spawn-actions">
        <button type="button" className="v2-toolbar-btn" onClick={onSetFromCamera}>
          <MapPin size={13} /> Set from camera
        </button>
        <button type="button" className="v2-toolbar-btn" onClick={() => onSelectSpawnInScene?.()}>
          Select marker
        </button>
        <button type="button" className="v2-toolbar-btn" onClick={onResetSpawn}>
          <RotateCcw size={13} /> Reset
        </button>
      </div>
    </div>
  );
}

// ─── Asset Picker Modal ───────────────────────────────────────────────────────

function AssetPickerModal({ open, adminApiKey, onClose, onSelect }) {
  const [assets, setAssets] = useState(null); // null = not yet fetched
  const [error, setError] = useState(null);

  const loading = assets === null && error === null;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    loadAdminAssets(adminApiKey, { kind: "IMAGE", status: "READY", limit: 50 })
      .then((data) => {
        if (!cancelled) setAssets(Array.isArray(data) ? data : (data.assets ?? []));
      }).catch((err) => {
        if (!cancelled) setError(err.message ?? "Failed to load assets");
      });
    return () => { cancelled = true; };
  }, [open, adminApiKey]);

  if (!open) return null;

  return (
    <div className="v2-asset-picker-overlay" onClick={onClose}>
      <div className="v2-asset-picker-modal" onClick={(e) => e.stopPropagation()}>
        <div className="v2-asset-picker-header">
          <span>Choose existing image</span>
          <button type="button" className="v2-modal-close" onClick={onClose}>✕</button>
        </div>
        {loading && <p className="v2-panel-msg">Loading…</p>}
        {error && <p className="v2-panel-warning">⚠ {error}</p>}
        {!loading && !error && assets.length === 0 && (
          <p className="v2-panel-msg">No ready images found. Upload an image asset first.</p>
        )}
        {!loading && assets.length > 0 && (
          <div className="v2-asset-picker-grid">
            {assets.map((asset) => (
              <button
                key={asset.id}
                type="button"
                className="v2-asset-picker-card"
                title={asset.filename ?? asset.key}
                onClick={() => { onSelect(asset.id, asset.url); onClose(); }}
              >
                <img src={asset.url} alt={asset.filename ?? asset.key} loading="lazy" />
                <span>{asset.filename ?? asset.key}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Thumbnail Inspector ──────────────────────────────────────────────────────

function ThumbnailInspector({ thumbnailUrl, onCapture, onUpload, uploadRef, onChooseExisting, adminApiKey }) {
  const [pickerOpen, setPickerOpen] = useState(false);
  return (
    <div>
      {thumbnailUrl ? (
        <div className="v2-thumbnail-preview">
          <img src={thumbnailUrl} alt="Showroom thumbnail" style={{ width: "100%", height: "auto", borderRadius: "4px" }} />
        </div>
      ) : (
        <p className="v2-panel-msg">No thumbnail set. Capture from the 3D viewport or upload an image.</p>
      )}
      <div className="v2-spawn-actions">
        <button type="button" className="v2-toolbar-btn" onClick={onCapture} title="Capture thumbnail from current viewport">
          Capture
        </button>
        <button type="button" className="v2-toolbar-btn" onClick={() => uploadRef?.current?.click()} title="Upload a custom thumbnail image">
          Upload
        </button>
        <button type="button" className="v2-toolbar-btn" onClick={() => setPickerOpen(true)} title="Choose from existing image assets">
          Choose existing
        </button>
        <input
          ref={uploadRef}
          type="file"
          accept="image/*"
          style={{ display: "none" }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onUpload(file);
            e.target.value = "";
          }}
        />
      </div>
      <AssetPickerModal
        key={String(pickerOpen)}
        open={pickerOpen}
        adminApiKey={adminApiKey}
        onClose={() => setPickerOpen(false)}
        onSelect={onChooseExisting}
      />
    </div>
  );
}

// ─── Override Inspector (per-placement) ──────────────────────────────────────

function OverrideSelect({ label, value, onChange, children }) {
  return (
    <div className="v2-prop-field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
    </div>
  );
}

function OverrideInspector({ placement, environments, onUpdateOverrides }) {
  const overrides = placement.overrides ?? {};
  const product = placement.product ?? {};
  const colors = product.colors ?? [];
  const materials = product.materials ?? [];
  const isInteractive = placement.isInteractive !== false;

  if (!isInteractive) {
    return (
      <p className="v2-panel-msg">
        Overrides apply to interactive placements. Enable &ldquo;Interactive product&rdquo; to configure.
      </p>
    );
  }

  const productMissing = !product.id || product.status === "MISSING";
  const productNotPublished = product.status && product.status !== "PUBLISHED" && product.status !== "MISSING";

  function setOverride(field, rawValue) {
    const next = { ...overrides };
    if (rawValue === "" || rawValue === null) {
      delete next[field];
    } else if (rawValue === "true") {
      next[field] = true;
    } else if (rawValue === "false") {
      next[field] = false;
    } else {
      next[field] = rawValue;
    }
    onUpdateOverrides(Object.keys(next).length === 0 ? null : next);
  }

  return (
    <div>
      {productMissing && (
        <p className="v2-panel-warning">⚠ Product not found — overrides cannot be validated at publish time</p>
      )}
      {productNotPublished && (
        <p className="v2-panel-warning">⚠ Product is {product.status} — will block publish</p>
      )}

      <OverrideSelect
        label="Environment"
        value={overrides.environmentId ?? ""}
        onChange={(v) => setOverride("environmentId", v || null)}
      >
        <option value="">Inherit (product default)</option>
        {(environments ?? []).map((env) => (
          <option key={env.id} value={env.id}>{env.name}</option>
        ))}
      </OverrideSelect>

      {colors.length > 0 && (
        <OverrideSelect
          label="Color"
          value={overrides.colorId ?? ""}
          onChange={(v) => setOverride("colorId", v || null)}
        >
          <option value="">Inherit (product default)</option>
          {colors.map((c) => (
            <option key={c.id} value={c.id}>{c.label}</option>
          ))}
        </OverrideSelect>
      )}

      {materials.length > 0 && (
        <OverrideSelect
          label="Material"
          value={overrides.materialId ?? ""}
          onChange={(v) => setOverride("materialId", v || null)}
        >
          <option value="">Inherit (product default)</option>
          {materials.map((m) => (
            <option key={m.id} value={m.id}>{m.label}</option>
          ))}
        </OverrideSelect>
      )}

      <OverrideSelect
        label="Hotspots"
        value={overrides.hotspotsVisible !== undefined ? String(overrides.hotspotsVisible) : ""}
        onChange={(v) => setOverride("hotspotsVisible", v)}
      >
        <option value="">Inherit (product default)</option>
        <option value="true">Visible</option>
        <option value="false">Hidden</option>
      </OverrideSelect>

      <OverrideSelect
        label="Tour"
        value={overrides.tourAvailable !== undefined ? String(overrides.tourAvailable) : ""}
        onChange={(v) => setOverride("tourAvailable", v)}
      >
        <option value="">Inherit (product default)</option>
        <option value="true">Available</option>
        <option value="false">Disabled</option>
      </OverrideSelect>

      <OverrideSelect
        label="Intro animation"
        value={overrides.introAnimation !== undefined ? String(overrides.introAnimation) : ""}
        onChange={(v) => setOverride("introAnimation", v)}
      >
        <option value="">Inherit (product default)</option>
        <option value="true">Play</option>
        <option value="false">Skip</option>
      </OverrideSelect>
    </div>
  );
}

// ─── Main PropertyPanel ───────────────────────────────────────────────────────

export function PropertyPanel({
  showroom,
  placement,
  selectedSpawn,
  environments,
  placementBaseline,
  skipResetConfirmation,
  onUpdateShowroom,
  onUpdatePlacement,
  onUpdateTransform,
  onUpdateRoomConfig,
  onUpdateSpawnPoint,
  onSelectSpawnInScene,
  onSetFromCamera,
  onResetSpawn,
  onResetToBaseline,
  onSetSkipResetConfirmation,
  onSnapToFloor,
  onDuplicate,
  onDelete,
  onCaptureThumbnail,
  onUploadThumbnail,
  onChooseExistingThumbnail,
  thumbnailUploadRef,
  adminApiKey,
}) {
  // Reset-confirm state must be declared before any conditional return (Rules of Hooks)
  const [pendingReset, setPendingReset] = useState(false);
  const [skipConfirmNext, setSkipConfirmNext] = useState(false);

  function updateRoomConfigField(field, value) {
    const current = showroom.roomConfig ?? {};
    onUpdateRoomConfig({ ...current, [field]: value }, `Update ${field}`);
  }

  // Spawn Inspector (when spawn marker is selected)
  if (selectedSpawn) {
    return (
      <div className="v2-inspector-scroll">
        <div className="v2-inspector-title">Spawn Point</div>
        <Section title="Position and direction">
          <SpawnInspector
            showroom={showroom}
            onUpdateSpawnPoint={onUpdateSpawnPoint}
            onSelectSpawnInScene={onSelectSpawnInScene}
            onSetFromCamera={onSetFromCamera}
            onResetSpawn={onResetSpawn}
          />
        </Section>
      </div>
    );
  }

  // Showroom inspector (nothing selected)
  if (!placement) {
    const spaceType = showroom.spaceType;
    const roomConfig = showroom.roomConfig ?? {};

    return (
      <div className="v2-inspector-scroll">
        <div className="v2-inspector-title">Showroom Inspector</div>

        <Section title="General">
          <label className="v2-prop-field">
            <span>Name</span>
            <input
              type="text"
              value={showroom.name}
              onChange={(event) => onUpdateShowroom({ name: event.target.value }, "Rename showroom")}
            />
          </label>
          <label className="v2-prop-field">
            <span>Description</span>
            <textarea
              value={showroom.description ?? ""}
              onChange={(event) => onUpdateShowroom({ description: event.target.value }, "Update description")}
            />
          </label>
          <div className="v2-info-row"><span>Status</span><strong>{showroom.status}</strong></div>
          <div className="v2-info-row"><span>Space type</span><strong>{spaceType.replaceAll("_", " ")}</strong></div>
        </Section>

        <Section title="Thumbnail">
          <ThumbnailInspector
            thumbnailUrl={showroom.thumbnailUrl ?? null}
            onCapture={onCaptureThumbnail}
            onUpload={onUploadThumbnail}
            uploadRef={thumbnailUploadRef}
            onChooseExisting={onChooseExistingThumbnail}
            adminApiKey={adminApiKey}
          />
        </Section>

        <Section title="Room settings">
          {spaceType === "INFINITE_STUDIO" && (
            <InfiniteStudioSettings roomConfig={roomConfig} onUpdate={updateRoomConfigField} />
          )}
          {(spaceType === "BOUNDED_ROOM" || spaceType === "TEMPLATE") && (
            <BoundedRoomSettings roomConfig={roomConfig} onUpdate={updateRoomConfigField} />
          )}
        </Section>

        <Section title="Visitor movement">
          <WalkSpeedSettings roomConfig={roomConfig} onUpdate={updateRoomConfigField} />
        </Section>

        <Section
          title="Spawn point"
          action={
            <button type="button" className="v2-toolbar-btn v2-spawn-select-btn" onClick={onSelectSpawnInScene}>
              <MapPin size={13} /> Select
            </button>
          }
        >
          <SpawnInspector
            showroom={showroom}
            onUpdateSpawnPoint={onUpdateSpawnPoint}
            onSelectSpawnInScene={onSelectSpawnInScene}
            onSetFromCamera={onSetFromCamera}
            onResetSpawn={onResetSpawn}
          />
        </Section>
      </div>
    );
  }

  // Placement inspector
  const position = placement.position ?? [0, 0, 0];
  const rotation = placement.rotation ?? [0, 0, 0];
  const scale = placement.scale ?? [1, 1, 1];
  const rotationDegrees = rotation.map(toDegrees);
  const assetStatus = placement.product?.modelAsset?.status ?? "NO READY ASSET";
  const changed = hasChanged(placement, placementBaseline);

  function handleResetClick() {
    if (!changed) return;
    if (skipResetConfirmation) {
      onResetToBaseline?.(placement.id);
    } else {
      setSkipConfirmNext(false);
      setPendingReset(true);
    }
  }

  function confirmReset() {
    if (skipConfirmNext) onSetSkipResetConfirmation?.(true);
    onResetToBaseline?.(placement.id);
    setPendingReset(false);
  }

  return (
    <div className="v2-inspector-scroll">
      <div className="v2-inspector-title">{placement.instanceLabel}</div>
      {pendingReset && (
        <div className="v2-reset-confirm">
          <p>Reset all fields to session baseline?</p>
          <label className="v2-toggle-field">
            <input
              type="checkbox"
              checked={skipConfirmNext}
              onChange={(e) => setSkipConfirmNext(e.target.checked)}
            />
            <span>Do not ask again this session</span>
          </label>
          <div className="v2-reset-confirm-actions">
            <button type="button" className="v2-toolbar-btn v2-danger-btn" onClick={confirmReset}>Reset</button>
            <button type="button" className="v2-toolbar-btn" onClick={() => setPendingReset(false)}>Cancel</button>
          </div>
        </div>
      )}
      <Section
        collapsible
        initialOpen
        title="Transform"
        action={
          <button
            type="button"
            title={changed ? "Reset all fields to session baseline" : "Already at session baseline"}
            className={`v2-reset-btn${changed ? " v2-reset-btn--changed" : ""}`}
            disabled={!changed}
            onClick={handleResetClick}
          >
            <RotateCcw size={14} />
          </button>
        }
      >
        <div className="v2-prop-group"><span>Position (m)</span><Vec3Row value={position} step={0.1} onChange={(value) => onUpdateTransform(placement.id, { position: value }, "Move placement")} /></div>
        <div className="v2-prop-group"><span>Rotation (deg)</span><Vec3Row value={rotationDegrees} step={1} onChange={(value) => onUpdateTransform(placement.id, { rotation: value.map(toRadians) }, "Rotate placement")} /></div>
        <div className="v2-prop-group"><span>Scale</span><Vec3Row value={scale} step={0.05} min={0.001} onChange={(value) => onUpdateTransform(placement.id, { scale: value }, "Scale placement")} /></div>
      </Section>

      <Section collapsible initialOpen title="Identity">
        <label className="v2-prop-field">
          <span>Instance label</span>
          <input
            type="text"
            value={placement.instanceLabel}
            onChange={(event) => onUpdatePlacement(placement.id, { instanceLabel: event.target.value }, "Rename placement")}
          />
        </label>
        <div className="v2-info-row"><span>Source</span><strong>{placement.product?.name ?? placement.productId}</strong></div>
        <div className="v2-info-row"><span>Product status</span><strong>{placement.product?.status ?? "MISSING"}</strong></div>
        <div className="v2-info-row"><span>Asset status</span><strong>{assetStatus}</strong></div>
      </Section>

      <Section collapsible initialOpen title="Behavior">
        <label className="v2-toggle-field">
          <input
            type="checkbox"
            checked={placement.isInteractive !== false}
            onChange={(event) => onUpdatePlacement(placement.id, { isInteractive: event.target.checked }, "Update behavior")}
          />
          <span>Interactive product</span>
        </label>
        <p className="v2-panel-msg">Background products remain selectable in the Editor but cannot be opened by visitors.</p>
      </Section>

      <Section collapsible initialOpen={false} title="Overrides">
        <OverrideInspector
          placement={placement}
          environments={environments}
          onUpdateOverrides={(overrides) => onUpdatePlacement(placement.id, { overrides }, "Update overrides")}
        />
      </Section>

      <Section collapsible initialOpen={false} title="Danger zone">
        <div className="v2-danger-actions">
          {onSnapToFloor && (
            <button type="button" className="v2-toolbar-btn" title="Move model so its lowest point touches Y=0" onClick={() => onSnapToFloor(placement.id)}>
              <ArrowDownToLine size={14} /> Snap to floor
            </button>
          )}
          <button type="button" className="v2-toolbar-btn" onClick={() => onDuplicate(placement.id)}><Copy size={14} /> Duplicate</button>
          <button type="button" className="v2-toolbar-btn v2-danger-btn" onClick={() => onDelete(placement.id)}><Trash2 size={14} /> Remove</button>
        </div>
      </Section>
    </div>
  );
}
