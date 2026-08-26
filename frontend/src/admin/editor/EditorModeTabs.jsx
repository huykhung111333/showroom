import { useTranslation } from "react-i18next";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import {
  PRODUCT_EDITOR_CONTEXTS,
  getProductEditorContextForMode,
  getProductEditorModesForContext,
  resolveProductEditorContextSelection,
} from "./productEditorWorkspaceContext";

const CONTEXT_TABS = [
  { context: PRODUCT_EDITOR_CONTEXTS.PRODUCT, labelKey: "modeTabs.contexts.product" },
  { context: PRODUCT_EDITOR_CONTEXTS.APPEARANCE, labelKey: "modeTabs.contexts.appearance" },
  { context: PRODUCT_EDITOR_CONTEXTS.EXPERIENCE, labelKey: "modeTabs.contexts.experience" },
];

const MODE_TABS = {
  asset: { labelKey: "modeTabs.assets" },
  settings: { labelKey: "modeTabs.view" },
  gallery: { labelKey: "modeTabs.gallery" },
  variants: { labelKey: "modeTabs.variants" },
  hotspot: { labelKey: "modeTabs.hotspots" },
  intro: { labelKey: "modeTabs.intro" },
};

export function EditorModeTabs() {
  const { t } = useTranslation("editor");
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const setEditorMode = useProductEditorStore((s) => s.setEditorMode);
  const setInspectorTab = useProductEditorStore((s) => s.setInspectorTab);
  if (editorMode === "preview") return null;
  const activeContext = getProductEditorContextForMode(editorMode);
  const currentModes = getProductEditorModesForContext(activeContext).filter((mode) => mode !== "preview");

  const selectContext = (context) => {
    const next = resolveProductEditorContextSelection(context, editorMode);
    setEditorMode(next.mode);
    setInspectorTab(next.inspectorTab);
  };

  return (
    <div className="pe-workspace-nav">
      <div className="pe-mode-tabs" role="tablist" aria-label={t("modeTabs.ariaLabel")}>
        {CONTEXT_TABS.map(({ context, labelKey }, index) => {
          const label = t(labelKey);
          return (
            <button
              key={context}
              type="button"
              className={`pe-mode-tab${activeContext === context ? " pe-mode-tab--active" : ""}`}
              onClick={() => selectContext(context)}
              title={label}
              role="tab"
              aria-selected={activeContext === context}
              aria-controls="product-editor-workspace-panel"
              tabIndex={activeContext === context ? 0 : -1}
              onKeyDown={(event) => handleContextTabKeyDown(event, index, selectContext)}
            >
              <span className="pe-mode-tab-label">{label}</span>
            </button>
          );
        })}
      </div>
      {currentModes.length > 1 && (
        <div className={`pe-mode-subtabs pe-mode-subtabs--${activeContext}`} role="tablist" aria-label={t("modeTabs.sectionsAriaLabel")}>
          {currentModes.map((mode, index) => {
            const { labelKey } = MODE_TABS[mode];
            const label = t(labelKey);
            return (
              <button
                key={mode}
                type="button"
                className={`pe-mode-subtab${editorMode === mode ? " pe-mode-subtab--active" : ""}`}
                onClick={() => setEditorMode(mode)}
                role="tab"
                aria-selected={editorMode === mode}
                aria-controls="product-editor-workspace-panel"
                tabIndex={editorMode === mode ? 0 : -1}
                onKeyDown={(event) => handleModeTabKeyDown(event, index, currentModes, setEditorMode)}
              >
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

}

function handleContextTabKeyDown(event, index, selectContext) {
  const nextIndex = getNextTabIndex(event.key, index, CONTEXT_TABS.length);
  if (nextIndex == null) return;
  event.preventDefault();
  selectContext(CONTEXT_TABS[nextIndex].context);
  event.currentTarget.parentElement?.querySelectorAll('[role="tab"]')[nextIndex]?.focus();
}

function handleModeTabKeyDown(event, index, modes, setEditorMode) {
  const nextIndex = getNextTabIndex(event.key, index, modes.length);
  if (nextIndex == null) return;
  event.preventDefault();
  setEditorMode(modes[nextIndex]);
  event.currentTarget.parentElement?.querySelectorAll('[role="tab"]')[nextIndex]?.focus();
}

function getNextTabIndex(key, index, length) {
  if (key === "ArrowRight" || key === "ArrowDown") return (index + 1) % length;
  if (key === "ArrowLeft" || key === "ArrowUp") return (index - 1 + length) % length;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return null;
}
