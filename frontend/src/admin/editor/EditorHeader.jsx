import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { StatusBadge } from "../AdminCommon";
import { AutosaveIndicator } from "./AutosaveIndicator";
import { PublishButton } from "./PublishButton";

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
        <input
          className="pe-name-input"
          value={draftName ?? productMeta?.name ?? ""}
          onChange={(e) => updateConfig({ name: e.target.value })}
          placeholder="Product name"
          aria-label="Product name"
        />
        {productMeta?.status && <StatusBadge status={productMeta.status} />}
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
