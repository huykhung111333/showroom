import { Box, Clapperboard, Eye, Images, MapPin, Palette } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

const TABS = [
  { mode: "asset",    labelKey: "modeTabs.assets",   Icon: Box },
  { mode: "settings", labelKey: "modeTabs.view",     Icon: Eye },
  { mode: "gallery",  labelKey: "modeTabs.gallery",  Icon: Images },
  { mode: "variants", labelKey: "modeTabs.variants", Icon: Palette },
  { mode: "hotspot",  labelKey: "modeTabs.hotspots", Icon: MapPin },
  { mode: "intro",    labelKey: "modeTabs.intro",    Icon: Clapperboard },
];

export function EditorModeTabs() {
  const { t } = useTranslation("editor");
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const setEditorMode = useProductEditorStore((s) => s.setEditorMode);

  return (
    <div className="pe-mode-tabs" role="tablist" aria-label={t("modeTabs.ariaLabel")}>
      {TABS.map(({ mode, labelKey, Icon }, index) => {
        const label = t(labelKey);
        return (
          <button
            key={mode}
            type="button"
            className={`pe-mode-tab${editorMode === mode ? " pe-mode-tab--active" : ""}`}
            onClick={() => setEditorMode(mode)}
            title={label}
            role="tab"
            aria-selected={editorMode === mode}
            aria-controls="product-editor-workspace-panel"
            tabIndex={editorMode === mode ? 0 : -1}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
          >
            <Icon size={15} strokeWidth={1.75} />
            <span className="pe-mode-tab-label">{label}</span>
          </button>
        );
      })}
    </div>
  );

  function handleTabKeyDown(event, index) {
    let nextIndex = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (index + 1) % TABS.length;
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (index - 1 + TABS.length) % TABS.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = TABS.length - 1;
    if (nextIndex == null) return;
    event.preventDefault();
    setEditorMode(TABS[nextIndex].mode);
    event.currentTarget.parentElement?.querySelectorAll('[role="tab"]')[nextIndex]?.focus();
  }
}
