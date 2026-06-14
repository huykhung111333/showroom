import { useState } from "react";
import { Trash2 } from "lucide-react";

function NumberInput({ label, value, onChange, step = 0.01, precision = 3 }) {
  const [raw, setRaw] = useState(null); // null = use formatted value

  return (
    <label className="v2-prop-input">
      <span className="v2-prop-label">{label}</span>
      <input
        type="number"
        step={step}
        value={raw ?? Number(value).toFixed(precision)}
        onChange={(e) => {
          setRaw(e.target.value);
          const n = parseFloat(e.target.value);
          if (!isNaN(n)) onChange(n);
        }}
        onBlur={() => setRaw(null)}
      />
    </label>
  );
}

function Vec3Row({ value = [0, 0, 0], onChange, step, precision }) {
  return (
    <div className="v2-vec3-row">
      {["X", "Y", "Z"].map((axis, i) => (
        <NumberInput
          key={axis}
          label={axis}
          value={value[i] ?? 0}
          step={step}
          precision={precision}
          onChange={(n) => {
            const next = [...value];
            next[i] = n;
            onChange(next);
          }}
        />
      ))}
    </div>
  );
}

function rad(deg) { return deg * (Math.PI / 180); }
function deg(r) { return r * (180 / Math.PI); }

export function PropertyPanel({ placement, onUpdateTransform, onUpdateLabel, onUpdateInteractive, onDelete }) {
  const [tab, setTab] = useState("transform");

  if (!placement) {
    return (
      <div className="v2-panel v2-panel--empty">
        <p className="admin-muted">Select a product in the scene to edit its properties.</p>
      </div>
    );
  }

  const pos = placement.position
    ? (Array.isArray(placement.position) ? placement.position : [placement.position.x ?? 0, placement.position.y ?? 0, placement.position.z ?? 0])
    : [placement.positionX ?? 0, placement.positionY ?? 0, placement.positionZ ?? 0];

  const rot = placement.rotation
    ? (Array.isArray(placement.rotation) ? placement.rotation : [placement.rotation.x ?? 0, placement.rotation.y ?? 0, placement.rotation.z ?? 0])
    : [placement.rotationX ?? 0, placement.rotationY ?? 0, placement.rotationZ ?? 0];

  const scl = placement.scale
    ? (Array.isArray(placement.scale) ? placement.scale : [placement.scale.x ?? 1, placement.scale.y ?? 1, placement.scale.z ?? 1])
    : [placement.scaleX ?? 1, placement.scaleY ?? 1, placement.scaleZ ?? 1];

  const rotDeg = rot.map(deg);

  return (
    <div className="v2-panel">
      <div className="v2-panel-header v2-panel-header--placement">
        <div>
          <h3 className="v2-placement-name">{placement.instanceLabel || placement.product?.name || "Unnamed"}</h3>
          <p className="admin-muted" style={{ fontSize: "0.8em" }}>{placement.product?.name}</p>
        </div>
        <button
          type="button"
          className="admin-danger-button v2-delete-btn"
          onClick={() => onDelete(placement.id)}
          title="Remove from scene"
        >
          <Trash2 size={14} />
        </button>
      </div>

      <div className="v2-tab-bar">
        {["transform", "settings"].map((t) => (
          <button
            key={t}
            type="button"
            className={`v2-tab${tab === t ? " v2-tab--active" : ""}`}
            onClick={() => setTab(t)}
          >
            {t === "transform" ? "Transform" : "Settings"}
          </button>
        ))}
      </div>

      {tab === "transform" && (
        <div className="v2-prop-section">
          <div className="v2-prop-group">
            <span className="v2-prop-group-label">Position</span>
            <Vec3Row
              value={pos}
              step={0.1}
              precision={3}
              onChange={(v) => onUpdateTransform(placement.id, { position: v })}
            />
          </div>
          <div className="v2-prop-group">
            <span className="v2-prop-group-label">Rotation (°)</span>
            <Vec3Row
              value={rotDeg}
              step={1}
              precision={1}
              onChange={(v) => onUpdateTransform(placement.id, { rotation: v.map(rad) })}
            />
          </div>
          <div className="v2-prop-group">
            <span className="v2-prop-group-label">Scale</span>
            <Vec3Row
              value={scl}
              step={0.05}
              precision={3}
              onChange={(v) => onUpdateTransform(placement.id, { scale: v })}
            />
          </div>
        </div>
      )}

      {tab === "settings" && (
        <div className="v2-prop-section">
          <label className="v2-prop-field">
            <span>Label (hover tooltip)</span>
            <input
              type="text"
              value={placement.instanceLabel ?? ""}
              placeholder={placement.product?.name ?? ""}
              onChange={(e) => onUpdateLabel(placement.id, e.target.value)}
            />
          </label>

          <label className="v2-toggle-field">
            <input
              type="checkbox"
              checked={placement.isInteractive !== false}
              onChange={(e) => onUpdateInteractive(placement.id, e.target.checked)}
            />
            <span>Interactive (visitors can open product)</span>
          </label>
        </div>
      )}
    </div>
  );
}
