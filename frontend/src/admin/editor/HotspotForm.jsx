import { useProductEditorStore } from "../../stores/useProductEditorStore";

const ICON_TYPES = [
  { value: "info", label: "Info (i)" },
  { value: "zoom", label: "Zoom (⊕)" },
  { value: "link", label: "Link (↗)" },
  { value: "custom", label: "Custom" },
];

const ACTION_TYPES = [
  { value: "show_text", label: "Show text" },
  { value: "open_url", label: "Open URL" },
  { value: "zoom_in", label: "Zoom to point" },
];

export function HotspotForm({ localId }) {
  const hotspot = useProductEditorStore((s) =>
    s.draftConfig.hotspots?.find((h) => h.localId === localId),
  );
  const updateHotspot = useProductEditorStore((s) => s.updateHotspot);
  const removeHotspot = useProductEditorStore((s) => s.removeHotspot);

  if (!hotspot) return null;

  function field(key) {
    return (value) => updateHotspot(localId, { [key]: value });
  }

  return (
    <div className="pe-hotspot-form">
      <div className="pe-hotspot-form-header">
        <span className="pe-panel-title">Edit Hotspot</span>
        <button
          type="button"
          className="pe-danger-btn"
          title="Remove hotspot"
          onClick={() => removeHotspot(localId)}
        >
          Remove
        </button>
      </div>

      <label className="pe-label">
        <span>Title</span>
        <input
          value={hotspot.title ?? ""}
          onChange={(e) => field("title")(e.target.value)}
          placeholder="Hotspot title"
          maxLength={200}
        />
      </label>

      <label className="pe-label">
        <span>Description</span>
        <textarea
          rows={3}
          value={hotspot.description ?? ""}
          onChange={(e) => field("description")(e.target.value)}
          placeholder="What should the user see?"
          maxLength={2000}
        />
      </label>

      <label className="pe-label">
        <span>Icon</span>
        <select value={hotspot.iconType ?? "info"} onChange={(e) => field("iconType")(e.target.value)}>
          {ICON_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </label>

      <label className="pe-label">
        <span>Action</span>
        <select value={hotspot.actionType ?? "show_text"} onChange={(e) => field("actionType")(e.target.value)}>
          {ACTION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </label>

      {hotspot.actionType === "open_url" && (
        <label className="pe-label">
          <span>URL</span>
          <input
            type="url"
            value={hotspot.url ?? ""}
            onChange={(e) => field("url")(e.target.value)}
            placeholder="https://…"
          />
        </label>
      )}

      <div className="pe-pos-display">
        <span className="pe-muted pe-pos-label">Marker position</span>
        <code className="pe-pos-code">
          [{hotspot.markerPosition?.map((v) => v.toFixed(2)).join(", ")}]
        </code>
      </div>
    </div>
  );
}
