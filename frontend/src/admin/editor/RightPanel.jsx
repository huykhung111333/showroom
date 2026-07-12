import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { PublishChecklist } from "./PublishChecklist";
import { VersionPanel } from "./VersionPanel";
import { ProductInfoForm } from "./ProductInfoForm";
import { HotspotForm } from "./HotspotForm";

export function RightPanel({ adminApiKey }) {
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const selectedHotspotLocalId = useProductEditorStore((s) => s.selectedHotspotLocalId);

  if (editorMode === "hotspot" && selectedHotspotLocalId) {
    return (
      <div className="pe-right-panel">
        <HotspotForm localId={selectedHotspotLocalId} />
      </div>
    );
  }

  return (
    <div className="pe-right-panel">
      <VersionPanel adminApiKey={adminApiKey} />
      <PublishChecklist />
      <ProductInfoForm />
    </div>
  );
}
