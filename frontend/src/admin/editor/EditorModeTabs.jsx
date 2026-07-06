import { Box, Clapperboard, Eye, Images, MapPin, Navigation, Palette } from "lucide-react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

const TABS = [
  { mode: "asset",    label: "Assets",   Icon: Box },
  { mode: "settings", label: "View",     Icon: Eye },
  { mode: "gallery",  label: "Gallery",  Icon: Images },
  { mode: "variants", label: "Variants", Icon: Palette },
  { mode: "hotspot",  label: "Hotspots", Icon: MapPin },
  { mode: "tour",     label: "Tour",     Icon: Navigation },
  { mode: "intro",    label: "Intro",    Icon: Clapperboard },
];

export function EditorModeTabs() {
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const setEditorMode = useProductEditorStore((s) => s.setEditorMode);

  return (
    <nav className="pe-mode-tabs" aria-label="Editor modes">
      {TABS.map(({ mode, label, Icon }) => (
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
      ))}
    </nav>
  );
}
