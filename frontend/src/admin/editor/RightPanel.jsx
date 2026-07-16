import { useTranslation } from "react-i18next";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { PublishChecklist } from "./PublishChecklist";
import { VersionPanel } from "./VersionPanel";
import { ProductInfoForm } from "./ProductInfoForm";
import { HotspotForm } from "./HotspotForm";

const INSPECTOR_TABS = ["selection", "product", "publish"];

export function RightPanel({ adminApiKey }) {
  const { t } = useTranslation("editor");
  const inspectorTab = useProductEditorStore((state) => state.inspectorTab);
  const setInspectorTab = useProductEditorStore((state) => state.setInspectorTab);
  const selectedHotspotLocalId = useProductEditorStore((state) => state.selectedHotspotLocalId);
  const checklist = useProductEditorStore((state) => state.checklist);
  const issueCount = (checklist?.errors?.length ?? 0) + (checklist?.warnings?.length ?? 0);

  return (
    <div className="pe-right-panel">
      <button
        type="button"
        className={`pe-inspector-release pe-inspector-release--${checklist?.valid ? "ready" : "issues"}`}
        onClick={() => setInspectorTab("publish")}
      >
        <span>{t("inspector.releaseState")}</span>
        <strong>{checklist?.valid ? t("inspector.ready") : t("inspector.issueCount", { count: issueCount })}</strong>
      </button>

      <div className="pe-inspector-tabs" role="tablist" aria-label={t("inspector.ariaLabel")}>
        {INSPECTOR_TABS.map((tab, index) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={inspectorTab === tab}
            aria-controls="product-editor-inspector-panel"
            tabIndex={inspectorTab === tab ? 0 : -1}
            className={inspectorTab === tab ? "is-active" : ""}
            onClick={() => setInspectorTab(tab)}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
          >
            {t(`inspector.tabs.${tab}`)}
          </button>
        ))}
      </div>

      <div id="product-editor-inspector-panel" className="pe-inspector-panel" role="tabpanel">
        {inspectorTab === "selection" && (
          selectedHotspotLocalId
            ? <HotspotForm localId={selectedHotspotLocalId} />
            : (
              <div className="pe-inspector-empty" role="status">
                <strong>{t("inspector.noSelectionTitle")}</strong>
                <span>{t("inspector.noSelectionHint")}</span>
              </div>
            )
        )}
        {inspectorTab === "product" && <ProductInfoForm />}
        {inspectorTab === "publish" && (
          <>
            <PublishChecklist />
            <VersionPanel adminApiKey={adminApiKey} />
          </>
        )}
      </div>
    </div>
  );

  function handleTabKeyDown(event, index) {
    let nextIndex = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % INSPECTOR_TABS.length;
    if (event.key === "ArrowLeft") nextIndex = (index - 1 + INSPECTOR_TABS.length) % INSPECTOR_TABS.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = INSPECTOR_TABS.length - 1;
    if (nextIndex == null) return;
    event.preventDefault();
    setInspectorTab(INSPECTOR_TABS[nextIndex]);
    event.currentTarget.parentElement?.querySelectorAll('[role="tab"]')[nextIndex]?.focus();
  }
}
