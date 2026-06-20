import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { AutosaveIndicator } from "./AutosaveIndicator";
import { PublishButton } from "./PublishButton";

const STATUS_STYLES = {
  DRAFT:     { bg: "rgba(108,99,255,0.12)", color: "#9D97FF", border: "rgba(108,99,255,0.26)" },
  PUBLISHED: { bg: "rgba(61,214,140,0.12)", color: "#3DD68C", border: "rgba(61,214,140,0.26)" },
};

function EditorStatusPill({ status }) {
  if (!status) return null;
  const s = STATUS_STYLES[status];
  if (!s) return null;
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 4,
      padding: "3px 10px", borderRadius: 40,
      fontSize: 10, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase",
      background: s.bg, color: s.color, border: `1px solid ${s.border}`,
      flexShrink: 0,
    }}>
      <span style={{ width: 5, height: 5, borderRadius: "50%", background: "currentColor", display: "inline-block" }} />
      {status === "PUBLISHED" ? "Live" : "Draft"}
    </span>
  );
}

export function EditorHeader({ adminApiKey, onNavigate, onPublished }) {
  const productMeta = useProductEditorStore((s) => s.productMeta);
  const draftName = useProductEditorStore((s) => s.draftConfig.name);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);

  return (
    <header className="pe-topbar">
      <div className="pe-topbar-left">
        <button
          type="button"
          className="pe-back-btn"
          onClick={() => onNavigate("/admin/products")}
          title="Back to products"
        >
          ← Products
        </button>
        <span className="pe-breadcrumb-sep">›</span>
        <input
          className="pe-name-input"
          value={draftName ?? productMeta?.name ?? ""}
          onChange={(e) => updateConfig({ name: e.target.value })}
          placeholder="Product name…"
          aria-label="Product name"
        />
        <EditorStatusPill status={productMeta?.status} />
      </div>
      <div className="pe-topbar-center">
        <AutosaveIndicator />
      </div>
      <div className="pe-topbar-right">
        <PublishButton adminApiKey={adminApiKey} onPublished={onPublished} />
      </div>
    </header>
  );
}
