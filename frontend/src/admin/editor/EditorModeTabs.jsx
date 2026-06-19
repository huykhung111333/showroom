import { useProductEditorStore } from "../../stores/useProductEditorStore";

const TABS = [
  { mode: "settings", label: "Settings" },
  { mode: "asset", label: "Assets" },
  { mode: "variants", label: "Variants" },
  { mode: "hotspot", label: "Hotspots" },
  { mode: "tour", label: "Tour" },
  { mode: "preview", label: "Preview" },
];

export function EditorModeTabs() {
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const setEditorMode = useProductEditorStore((s) => s.setEditorMode);

  return (
    <nav className="pe-mode-tabs" aria-label="Editor modes">
      {TABS.map(({ mode, label }) => (
        <button
          key={mode}
          type="button"
          className={`pe-mode-tab${editorMode === mode ? " pe-mode-tab--active" : ""}`}
          onClick={() => setEditorMode(mode)}
          aria-current={editorMode === mode ? "page" : undefined}
        >
          {label}
        </button>
      ))}
    </nav>
  );
}
