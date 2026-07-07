import { Box, Clapperboard, Eye, Images, MapPin, Navigation, Palette } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

const TABS = [
  { mode: "asset",    labelKey: "modeTabs.assets",   Icon: Box },
  { mode: "settings", labelKey: "modeTabs.view",     Icon: Eye },
  { mode: "gallery",  labelKey: "modeTabs.gallery",  Icon: Images },
  { mode: "variants", labelKey: "modeTabs.variants", Icon: Palette },
  { mode: "hotspot",  labelKey: "modeTabs.hotspots", Icon: MapPin },
  { mode: "tour",     labelKey: "modeTabs.tour",     Icon: Navigation },
  { mode: "intro",    labelKey: "modeTabs.intro",    Icon: Clapperboard },
];

export function EditorModeTabs() {
  const { t } = useTranslation("editor");
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const setEditorMode = useProductEditorStore((s) => s.setEditorMode);

  return (
    <nav className="pe-mode-tabs" aria-label={t("modeTabs.ariaLabel")}>
      {TABS.map(({ mode, labelKey, Icon }) => {
        const label = t(labelKey);
        return (
          <button
            key={mode}
            type="button"
            className={`pe-mode-tab${editorMode === mode ? " pe-mode-tab--active" : ""}`}
            onClick={() => setEditorMode(mode)}
            aria-label={label}
            title={label}
            aria-current={editorMode === mode ? "page" : undefined}
          >
            <Icon size={15} strokeWidth={1.75} />
            <span className="sr-only">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
