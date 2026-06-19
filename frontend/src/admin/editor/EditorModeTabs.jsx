import { Box, Eye, MapPin, Navigation, Palette, Settings } from "lucide-react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

const TABS = [
  { mode: "settings", label: "Settings", Icon: Settings },
  { mode: "asset",    label: "Assets",   Icon: Box },
  { mode: "variants", label: "Variants", Icon: Palette },
  { mode: "hotspot",  label: "Hotspots", Icon: MapPin },
  { mode: "tour",     label: "Tour",     Icon: Navigation },
  { mode: "preview",  label: "Preview",  Icon: Eye },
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
          title={label}
          className={`pe-mode-tab${editorMode === mode ? " pe-mode-tab--active" : ""}`}
          onClick={() => setEditorMode(mode)}
          aria-label={label}
          aria-current={editorMode === mode ? "page" : undefined}
        >
          <Icon size={16} strokeWidth={1.75} />
        </button>
      ))}
    </nav>
  );
}
