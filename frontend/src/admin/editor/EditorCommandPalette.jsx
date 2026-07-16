import { useEffect, useMemo, useRef, useState } from "react";
import { Command } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function EditorCommandPalette() {
  const { t } = useTranslation("editor");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputRef = useRef(null);
  const setEditorMode = useProductEditorStore((state) => state.setEditorMode);
  const setInspectorTab = useProductEditorStore((state) => state.setInspectorTab);
  const undoDraft = useProductEditorStore((state) => state.undoDraft);
  const redoDraft = useProductEditorStore((state) => state.redoDraft);
  const triggerSave = useProductEditorStore((state) => state._triggerImmediateSave);
  const toggleCanvasFocusMode = useProductEditorStore((state) => state.toggleCanvasFocusMode);

  const commands = useMemo(() => [
    ...[
      ["asset", "product"],
      ["settings", "appearance"],
      ["gallery", "media"],
      ["variants", "variants"],
      ["hotspot", "annotations"],
      ["intro", "presentation"],
      ["preview", "preview"],
    ].map(([mode, label]) => ({
      id: `workspace-${mode}`,
      label: t("commandPalette.openWorkspace", { workspace: t(`commandPalette.workspaces.${label}`) }),
      run: () => setEditorMode(mode),
    })),
    { id: "publish", label: t("commandPalette.openPublish"), run: () => setInspectorTab("publish") },
    { id: "save", label: t("commandPalette.save"), run: triggerSave },
    { id: "undo", label: t("commandPalette.undo"), run: undoDraft },
    { id: "redo", label: t("commandPalette.redo"), run: redoDraft },
    { id: "focus", label: t("commandPalette.focusCanvas"), run: toggleCanvasFocusMode },
  ], [redoDraft, setEditorMode, setInspectorTab, t, toggleCanvasFocusMode, triggerSave, undoDraft]);

  const filteredCommands = commands.filter((command) => command.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));

  useEffect(() => {
    function handleKeyDown(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setQuery("");
        setOpen((value) => !value);
      }
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  function execute(command) {
    command.run();
    setOpen(false);
  }

  return (
    <>
      <button type="button" className="pe-header-btn pe-command-trigger" onClick={() => { setQuery(""); setOpen(true); }} aria-label={t("commandPalette.open")} title={t("commandPalette.openHint")}>
        <Command size={14} />
        <kbd>Ctrl K</kbd>
      </button>
      {open && (
        <div className="pe-command-backdrop" role="presentation" onMouseDown={() => setOpen(false)}>
          <div className="pe-command-palette" role="dialog" aria-modal="true" aria-label={t("commandPalette.title")} onMouseDown={(event) => event.stopPropagation()}>
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("commandPalette.search")}
              aria-label={t("commandPalette.search")}
              onKeyDown={(event) => {
                if (event.key === "Enter" && filteredCommands[0]) execute(filteredCommands[0]);
              }}
            />
            <div className="pe-command-results" role="listbox">
              {filteredCommands.map((command) => (
                <button key={command.id} type="button" role="option" aria-selected="false" onClick={() => execute(command)}>
                  {command.label}
                </button>
              ))}
              {filteredCommands.length === 0 && <p>{t("commandPalette.noResults")}</p>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
