import { useEffect, useLayoutEffect, useRef } from "react";
import { resolveEditorCommandShortcut } from "./editorCommands";
import { useShowroomEditorStore } from "../../stores/useShowroomEditorStore";

/**
 * Keeps the document-level listener stable while its eligibility and command
 * handler follow the current editor state. Dialogs retain complete ownership
 * of keyboard interaction.
 */
export function useShowroomEditorKeyboard({
  cameraNavigationActive,
  executeEditorCommand,
  placingLightOnSurface,
  stopLightPlacement,
}) {
  const contextRef = useRef(null);
  const executeCommandRef = useRef(null);

  useLayoutEffect(() => {
    contextRef.current = {
      cameraNavigationActive,
      placingLightOnSurface,
      stopLightPlacement,
    };
    executeCommandRef.current = executeEditorCommand;
  }, [cameraNavigationActive, executeEditorCommand, placingLightOnSurface, stopLightPlacement]);

  useEffect(() => {
    function handleKeyDown(event) {
      const context = contextRef.current;
      const modalOpen = Boolean(document.querySelector('[role="dialog"][aria-modal="true"], dialog[open]'));
      if (modalOpen) return;
      if (
        context?.placingLightOnSurface
        && event.key === "Enter"
        && !event.target?.closest?.("input, textarea, select, [contenteditable='true']")
      ) {
        event.preventDefault();
        context.stopLightPlacement();
        return;
      }
      const currentEditorState = useShowroomEditorStore.getState();
      const commandId = resolveEditorCommandShortcut(event, {
        cameraNavigationActive: Boolean(context?.cameraNavigationActive),
        canDeleteSelection: Boolean(currentEditorState.selectedPlacementId),
        canCopySelection: currentEditorState.selectedPlacementIds.length > 0,
        canPaste: currentEditorState.placementClipboard.length > 0,
        modalOpen,
      });
      if (!commandId) return;
      if (commandId !== "camera-key") event.preventDefault();
      executeCommandRef.current?.(commandId);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);
}
