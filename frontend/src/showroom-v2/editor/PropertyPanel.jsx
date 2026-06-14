import { Copy, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

function formatNumber(value, step) {
  return Number(value).toFixed(step >= 1 ? 1 : 3);
}

function NumberInput({ label, value, onChange, step = 0.01, min }) {
  const [draft, setDraft] = useState(() => formatNumber(value, step));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setDraft(formatNumber(value, step));
  }, [value, step]);

  return (
    <label className="v2-prop-input">
      <span className="v2-prop-label">{label}</span>
      <input
        type="number"
        step={step}
        min={min}
        value={draft}
        onFocus={() => {
          focusedRef.current = true;
        }}
        onChange={(event) => {
          const raw = event.target.value;
          setDraft(raw);
          const next = Number(raw);
          if (Number.isFinite(next) && (min === undefined || next >= min)) onChange(next);
        }}
        onBlur={() => {
          focusedRef.current = false;
          setDraft(formatNumber(value, step));
        }}
      />
    </label>
  );
}

function Vec3Row({ value, onChange, step, min }) {
  return (
    <div className="v2-vec3-row">
      {["X", "Y", "Z"].map((axis, index) => (
        <NumberInput
          key={axis}
          label={axis}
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

const toDegrees = (radians) => radians * (180 / Math.PI);
const toRadians = (degrees) => degrees * (Math.PI / 180);

function Section({ title, action, children }) {
  return (
    <section className="v2-inspector-section">
      <header><h3>{title}</h3>{action}</header>
      {children}
    </section>
  );
}

export function PropertyPanel({
  showroom,
  placement,
  onUpdateShowroom,
  onUpdatePlacement,
  onUpdateTransform,
  onDuplicate,
  onDelete,
}) {
  if (!placement) {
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
          <div className="v2-info-row"><span>Space</span><strong>{showroom.spaceType.replaceAll("_", " ")}</strong></div>
        </Section>
        <Section title="Room and spawn">
          <p className="v2-panel-msg">Room dimensions and visual spawn editing continue in Phase 4.</p>
        </Section>
      </div>
    );
  }

  const position = placement.position ?? [0, 0, 0];
  const rotation = placement.rotation ?? [0, 0, 0];
  const scale = placement.scale ?? [1, 1, 1];
  const rotationDegrees = rotation.map(toDegrees);
  const assetStatus = placement.product?.modelAsset?.status ?? "NO READY ASSET";

  return (
    <div className="v2-inspector-scroll">
      <div className="v2-inspector-title">{placement.instanceLabel}</div>
      <Section
        title="Transform"
        action={<button type="button" title="Reset transform" onClick={() => onUpdateTransform(placement.id, { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }, "Reset transform")}><RotateCcw size={14} /></button>}
      >
        <div className="v2-prop-group"><span>Position (m)</span><Vec3Row value={position} step={0.1} onChange={(value) => onUpdateTransform(placement.id, { position: value }, "Move placement")} /></div>
        <div className="v2-prop-group"><span>Rotation (deg)</span><Vec3Row value={rotationDegrees} step={1} onChange={(value) => onUpdateTransform(placement.id, { rotation: value.map(toRadians) }, "Rotate placement")} /></div>
        <div className="v2-prop-group"><span>Scale</span><Vec3Row value={scale} step={0.05} min={0.001} onChange={(value) => onUpdateTransform(placement.id, { scale: value }, "Scale placement")} /></div>
      </Section>

      <Section title="Identity">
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

      <Section title="Behavior">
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

      <Section title="Danger zone">
        <div className="v2-danger-actions">
          <button type="button" className="v2-toolbar-btn" onClick={() => onDuplicate(placement.id)}><Copy size={14} /> Duplicate</button>
          <button type="button" className="v2-toolbar-btn v2-danger-btn" onClick={() => onDelete(placement.id)}><Trash2 size={14} /> Remove</button>
        </div>
      </Section>
    </div>
  );
}
