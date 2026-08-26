import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  Clapperboard,
  Command,
  Eye,
  Focus,
  Image,
  Layers3,
  MapPin,
  Palette,
  Redo2,
  Save,
  Send,
  Undo2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { createProductEditorCommandItems } from "./productEditorCommands";

const commandIcons = {
  "workspace:asset": Box,
  "workspace:settings": Palette,
  "workspace:gallery": Image,
  "workspace:variants": Layers3,
  "workspace:hotspot": MapPin,
  "workspace:intro": Clapperboard,
  "workspace:preview": Eye,
  publish: Send,
  save: Save,
  undo: Undo2,
  redo: Redo2,
  focus: Focus,
};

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

  const executeCommand = useCallback((id) => {
    if (id.startsWith("workspace:")) {
      setEditorMode(id.slice("workspace:".length));
      return;
    }
    if (id === "publish") setInspectorTab("publish");
    if (id === "save") triggerSave();
    if (id === "undo") undoDraft();
    if (id === "redo") redoDraft();
    if (id === "focus") toggleCanvasFocusMode();
  }, [redoDraft, setEditorMode, setInspectorTab, toggleCanvasFocusMode, triggerSave, undoDraft]);
  const commands = useMemo(
    () => createProductEditorCommandItems(t, { execute: executeCommand }),
    [executeCommand, t],
  );

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filteredCommands = commands.filter((command) => (
    command.label.toLocaleLowerCase().includes(normalizedQuery)
    || command.description?.toLocaleLowerCase().includes(normalizedQuery)
  ));
  const commandGroups = [
    { id: "workspace", label: t("commandPalette.groups.workspace") },
    { id: "actions", label: t("commandPalette.groups.actions") },
  ].map((group) => ({
    ...group,
    commands: filteredCommands.filter((command) => command.group === group.id),
  })).filter((group) => group.commands.length > 0);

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
              {commandGroups.map((group) => (
                <div key={group.id} className={`pe-command-group pe-command-group--${group.id}`} role="group" aria-label={group.label}>
                  <div className="pe-command-group__label">{group.label}</div>
                  {group.commands.map((command) => {
                    const Icon = commandIcons[command.id] ?? Command;
                    return (
                      <button key={command.id} type="button" role="option" aria-selected="false" onClick={() => execute(command)}>
                        <span className="pe-command-result__icon" aria-hidden="true"><Icon size={16} /></span>
                        <span className="pe-command-result__content">
                          <span className="pe-command-result__label">{command.label}</span>
                          {command.description && <span className="pe-command-result__description">{command.description}</span>}
                        </span>
                        {command.shortcut && <kbd className="pe-command-result__shortcut">{command.shortcut}</kbd>}
                      </button>
                    );
                  })}
                </div>
              ))}
              {filteredCommands.length === 0 && <p>{t("commandPalette.noResults")}</p>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
