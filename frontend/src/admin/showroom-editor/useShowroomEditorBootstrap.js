import { useCallback, useEffect, useState } from "react";
import {
  getShowroomEditorData,
  listShowroomReviews,
  loadAdminAssetsPage,
  loadAdminEnvironments,
  validateShowroomEditor,
} from "../adminApi";
import { recoveryKey } from "../showroomEditorHelpers";
import { useShowroomEditorStore } from "../../stores/useShowroomEditorStore";
import { recordShowroomEditorEvent } from "../../monitoring";

/**
 * Session boundary for initial editor data. It owns only server-derived UI
 * state; draft content remains in the Showroom editor store and local UI
 * choices stay with the page/workspace controller.
 */
export function useShowroomEditorBootstrap({
  adminApiKey,
  initEditor,
  onOpened,
  setChecklist,
  setReviews,
  setSaveError,
  showroomId,
  submitForReviewAllowed,
  t,
  toast,
  updateConfig,
}) {
  const [assets, setAssets] = useState([]);
  const [environments, setEnvironments] = useState([]);
  const [loadState, setLoadState] = useState({ loading: true, error: null });
  const [checklistLoading, setChecklistLoading] = useState(false);

  const refreshChecklist = useCallback(async ({ showLoading = true } = {}) => {
    if (!showroomId) return null;
    const validationState = useShowroomEditorStore.getState();
    if (showLoading) setChecklistLoading(true);
    try {
      const nextChecklist = await validateShowroomEditor(showroomId, adminApiKey);
      setChecklist(nextChecklist, {
        expectedEditRevision: validationState.editRevision,
        expectedDraftVersion: validationState.draftVersion,
      });
      recordShowroomEditorEvent("showroom_editor.validation", {
        source: "readiness",
        result: nextChecklist.valid ? "succeeded" : "failed",
        reason: nextChecklist.valid ? "valid" : "invalid",
      });
      return nextChecklist;
    } catch (error) {
      recordShowroomEditorEvent("showroom_editor.validation", {
        source: "readiness",
        result: "failed",
        reason: error?.status === 401 ? "session" : "request",
      });
      setSaveError(error);
      return null;
    } finally {
      if (showLoading) setChecklistLoading(false);
    }
  }, [adminApiKey, setChecklist, setSaveError, showroomId]);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const [editorData, modelAssets, imageAssets, environmentItems] = await Promise.all([
          getShowroomEditorData(showroomId, adminApiKey, { signal: controller.signal }),
          loadAdminAssetsPage(adminApiKey, { kind: "MODEL", status: "READY", limit: 100, signal: controller.signal }).then((page) => page.data),
          loadAdminAssetsPage(adminApiKey, { kind: "IMAGE", status: "READY", excludePreviewOutputs: true, limit: 100, signal: controller.signal }).then((page) => page.data),
          loadAdminEnvironments(adminApiKey, { signal: controller.signal }).then((page) => page.data).catch((error) => {
            if (error.name !== "AbortError") toast?.(t("toasts.environmentPresetsFailedToLoad"));
            return [];
          }),
        ]);
        initEditor(showroomId, editorData.showroom, editorData.draft, editorData.checklist);
        try {
          const recovered = window.sessionStorage.getItem(recoveryKey(showroomId));
          if (recovered) {
            window.sessionStorage.removeItem(recoveryKey(showroomId));
            updateConfig(JSON.parse(recovered), "restore_recovered_changes");
            toast?.(t("toasts.restoredUnsavedChanges"));
          }
        } catch {
          // A malformed or unavailable recovery entry must not prevent editing.
        }
        setAssets([...modelAssets, ...imageAssets]);
        setEnvironments(environmentItems);
        setLoadState({ loading: false, error: null });
        onOpened?.();
        recordShowroomEditorEvent("showroom_editor.opened", { result: "succeeded" });
        void refreshChecklist();
      } catch (error) {
        if (error.name !== "AbortError") setLoadState({ loading: false, error });
      }
    }
    load();
    return () => controller.abort();
  }, [adminApiKey, initEditor, onOpened, refreshChecklist, showroomId, t, toast, updateConfig]);

  useEffect(() => {
    if (!showroomId || !submitForReviewAllowed) return undefined;
    let active = true;
    listShowroomReviews(showroomId, adminApiKey)
      .then((list) => { if (active) setReviews(Array.isArray(list) ? list : []); })
      .catch(() => {});
    return () => { active = false; };
  }, [showroomId, adminApiKey, submitForReviewAllowed, setReviews]);

  return {
    assets,
    checklistLoading,
    environments,
    loadState,
    setAssets,
  };
}
