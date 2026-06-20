import { Box, MapPin, Navigation, Palette, Settings } from "lucide-react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

const TABS = [
  { mode: "settings", label: "Scene",    Icon: Settings },
  { mode: "asset",    label: "Assets",   Icon: Box },
  { mode: "variants", label: "Variants", Icon: Palette },
  { mode: "hotspot",  label: "Hotspots", Icon: MapPin },
  { mode: "tour",     label: "Tour",     Icon: Navigation },
  // Preview moved to the floating canvas toolbar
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
          aria-current={editorMode === mode ? "page" : undefined}
        >
          <Icon size={15} strokeWidth={1.75} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
