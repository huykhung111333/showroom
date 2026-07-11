import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { PublishChecklist } from "./PublishChecklist";
import { VersionPanel } from "./VersionPanel";
import { ProductInfoForm } from "./ProductInfoForm";
import { HotspotForm } from "./HotspotForm";
import { TourStepForm } from "./TourStepForm";

export function RightPanel({ adminApiKey }) {
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const selectedHotspotLocalId = useProductEditorStore((s) => s.selectedHotspotLocalId);
  const selectedTourStepLocalId = useProductEditorStore((s) => s.selectedTourStepLocalId);

  if (editorMode === "hotspot" && selectedHotspotLocalId) {
    return (
      <div className="pe-right-panel">
        <HotspotForm localId={selectedHotspotLocalId} />
      </div>
    );
  }

  if (editorMode === "tour" && selectedTourStepLocalId) {
    return (
      <div className="pe-right-panel">
        <TourStepForm localId={selectedTourStepLocalId} />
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
