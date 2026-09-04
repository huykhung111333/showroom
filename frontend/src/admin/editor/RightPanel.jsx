import { useTranslation } from "react-i18next";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { PublishChecklist } from "./PublishChecklist";
import { VersionPanel } from "./VersionPanel";
import { ProductInfoForm } from "./ProductInfoForm";
import { HotspotForm } from "./HotspotForm";

export function RightPanel({ adminApiKey }) {
  const { t } = useTranslation("editor");
  const inspectorTab = useProductEditorStore((state) => state.inspectorTab);
  const setInspectorTab = useProductEditorStore((state) => state.setInspectorTab);
  const selectedHotspotLocalId = useProductEditorStore((state) => state.selectedHotspotLocalId);
  const checklist = useProductEditorStore((state) => state.checklist);
  const issueCount = (checklist?.errors?.length ?? 0) + (checklist?.warnings?.length ?? 0);
  const publishOpen = inspectorTab === "publish";
  const productInfoOpen = inspectorTab === "product";

  return (
    <div className="pe-right-panel">
      <button
        type="button"
        className={`pe-inspector-release pe-inspector-release--${checklist?.valid ? "ready" : "issues"}`}
        aria-expanded={publishOpen}
        aria-controls="product-editor-inspector-panel"
        onClick={() => setInspectorTab(publishOpen ? "selection" : "publish")}
      >
        <span>{t("inspector.releaseState")}</span>
        <strong>{checklist?.valid ? t("inspector.ready") : t("inspector.issueCount", { count: issueCount })}</strong>
      </button>

      <div id="product-editor-inspector-panel" className="pe-inspector-panel" role="region" aria-label={t("inspector.ariaLabel")}>
        {publishOpen ? (
          <>
            <PublishChecklist />
            <VersionPanel adminApiKey={adminApiKey} />
          </>
        ) : selectedHotspotLocalId ? <HotspotForm localId={selectedHotspotLocalId} />
          : productInfoOpen ? <ProductInfoForm />
            : <InspectorContextSummary onOpenProductInfo={() => setInspectorTab("product")} t={t} />}
      </div>
    </div>
  );

}

function InspectorContextSummary({ onOpenProductInfo, t }) {
  return (
    <div className="pe-inspector-context" role="status">
      <strong>{t("inspector.contextTitle")}</strong>
      <span>{t("inspector.contextHint")}</span>
      <button type="button" className="pe-btn pe-btn--sm pe-inspector-context-action" onClick={onOpenProductInfo}>
        {t("inspector.editProductInfo")}
      </button>
    </div>
  );
}
