import { useCallback, useEffect, useRef, useState } from "react";
import {
  getShowroomEditorData,
  patchShowroomDraft,
  publishShowroomEditor,
  restoreShowroomDraftRevision,
  setShowroomStatus,
  submitShowroomReview,
  validateShowroomEditor,
} from "../adminApi";
import { hasPendingLocalCaptures } from "../../stores/mediaGallery.js";
import { recoveryKey } from "../showroomEditorHelpers";
import { useShowroomEditorStore } from "../../stores/useShowroomEditorStore";
import { recordShowroomEditorEvent } from "../../monitoring";
import { createSingleFlightSaveCoordinator } from "./draftSaveCoordinator";

/**
 * X3 (MAINT-001): save/publish/review network orchestration extracted out of
 * ShowroomEditorPage.jsx, unchanged in behavior — see tasks/plan.md Phase 6
 * for the extraction notes and the characterization tests
 * (frontend/tests/showroom-v2-editor.spec.js: "draft revision conflict",
 * "session expiry during save") this was verified against.
 *
 * Split into two hooks, not one, because of a real ordering constraint:
 * ShowroomEditorPage.jsx's `refreshChecklist` (defined near the top of the
 * component) needs `setSaveError` — the shared error state — but the
 * orchestration *functions* need `resolvePendingLocalCaptures`, which isn't
 * assigned until much later in the component (a separate, still-inline
 * local-capture-promotion concern tied to captureRepoRef/promotionState —
 * untangling that coupling is deliberately a separate step). Calling a
 * single combined hook late enough to have `resolvePendingLocalCaptures`
 * would make `setSaveError` unavailable early enough for `refreshChecklist`
 * — a real "accessed before declared" bug, not just a lint nag.
 *
 * `useShowroomDraftState()` is called early (no dependencies) so its
 * setters are available immediately. `useShowroomDraftActions(...)` is
 * called later, once `resolvePendingLocalCaptures` exists, and takes the
 * state hook's return value plus wiring dependencies.
 */
export function useShowroomDraftState() {
  const [conflict, setConflict] = useState(false);
  const [conflictBusy, setConflictBusy] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [publishing, setPublishing] = useState(false);
  const [reviews, setReviews] = useState([]);

  return {
    conflict,
    setConflict,
    conflictBusy,
    setConflictBusy,
    sessionExpired,
    setSessionExpired,
    saveError,
    setSaveError,
    publishing,
    setPublishing,
    reviews,
    setReviews,
  };
}

export function useShowroomDraftActions(draftState, { showroomId, adminApiKey, toast, t, resolvePendingLocalCaptures }) {
  const { setConflict, setConflictBusy, setSessionExpired, setSaveError, setPublishing, setReviews } = draftState;

  const showroomStoreId = useShowroomEditorStore((state) => state.showroomId);
  const draftVersion = useShowroomEditorStore((state) => state.draftVersion);
  const initEditor = useShowroomEditorStore((state) => state.init);
  const markSaved = useShowroomEditorStore((state) => state.markSaved);
  const setChecklist = useShowroomEditorStore((state) => state.setChecklist);
  const setAutosaveStatus = useShowroomEditorStore((state) => state.setAutosaveStatus);
  // A ref closes the short React-state window where two clicks can arrive
  // before `publishing` has re-rendered the disabled controls.
  const operationInFlight = useRef(false);
  const latestSaveOnceRef = useRef(null);

  function handleRevisionConflict(error) {
    if (error?.status !== 409 || error?.details?.code !== "DRAFT_REVISION_CONFLICT") return false;
    setAutosaveStatus("conflict");
    setConflict(true);
    return true;
  }

  // Persist the in-memory draft before the session-expiry prompt so nothing is
  // lost when the operator re-authenticates.
  const handleSessionExpired = useCallback(() => {
    try {
      window.sessionStorage.setItem(
        recoveryKey(showroomId),
        JSON.stringify(useShowroomEditorStore.getState().draftConfig),
      );
    } catch {
      // Best effort; the store keeps the draft in memory regardless.
    }
    setSessionExpired(true);
  }, [setSessionExpired, showroomId]);

  // `auto: true` marks the ambient autosave timer specifically (the
  // isDirty-watching useEffect in ShowroomEditorPage.jsx) — every other
  // caller (Save button, Publish, Submit for review, Retry-promotion) is a
  // deliberate user action and must keep the default `auto: false`, which
  // always fully promotes a pending capture. Autosave, by contrast, must
  // never silently upload a capture the visitor hasn't committed to (a
  // captured image only stays local for ~1.2s otherwise, which is too
  // short to matter for "try a few angles, keep one").
  const saveOnce = useCallback(async ({ auto }) => {
    if (!showroomStoreId) return { status: "skipped", needsFollowUp: false };
    const liveConfig = useShowroomEditorStore.getState().draftConfig;
    const pendingCapture = auto && hasPendingLocalCaptures(liveConfig);

    let bodyConfig;
    if (pendingCapture) {
      // Autosave must not promote/upload a capture the visitor hasn't
      // committed to (see saveDraft's doc comment) — send the last
      // server-confirmed thumbnail/gallery instead of the live local-*
      // placeholder, which patchShowroomDraft would 400 on anyway.
      const { lastSyncedThumbnailAssetId, lastSyncedGallery } = useShowroomEditorStore.getState();
      bodyConfig = { ...liveConfig, thumbnailAssetId: lastSyncedThumbnailAssetId, gallery: lastSyncedGallery };
    } else {
      // Upload any not-yet-uploaded captures still referenced by the draft —
      // patchShowroomDraft 400s on a thumbnailAssetId/gallery assetId that
      // isn't a real READY asset, so local-* placeholders must be resolved
      // before this can proceed.
      const preflight = await resolvePendingLocalCaptures();
      if (!preflight.ok) return { status: "error", needsFollowUp: false };
      // Re-read after the preflight — it may have rewritten local-*
      // placeholder ids to real asset ids via resolveLocalCapture, and
      // `liveConfig` (read before the preflight ran) would now be stale.
      bodyConfig = useShowroomEditorStore.getState().draftConfig;
    }

    // Capture the edit revision at dispatch so a stale response cannot clobber
    // edits made while this save is in flight (see store.markSaved).
    const dispatchedRevision = useShowroomEditorStore.getState().editRevision;
    setAutosaveStatus("saving");
    setSaveError(null);
    try {
      // Read the revision at dispatch rather than from this render's closure:
      // a previous save may have just advanced it before this action runs.
      const expectedVersion = useShowroomEditorStore.getState().draftVersion ?? draftVersion;
      const body = await patchShowroomDraft(showroomStoreId, bodyConfig, expectedVersion, adminApiKey);
      markSaved(body, dispatchedRevision, { preserveDraftConfig: pendingCapture });
      const savedState = useShowroomEditorStore.getState();
      // A validation result is useful only for the exact contents just saved.
      // If a new local edit landed meanwhile (or a capture intentionally stays
      // local), leave the checklist visibly stale rather than certifying it.
      if (!pendingCapture && savedState.editRevision === dispatchedRevision && !savedState.isDirty) {
        try {
          const freshChecklist = await validateShowroomEditor(showroomId, adminApiKey);
          setChecklist(freshChecklist, {
            expectedEditRevision: dispatchedRevision,
            expectedDraftVersion: body.version ?? savedState.draftVersion,
          });
        } catch (validationError) {
          if (validationError.status === 401) handleSessionExpired();
          // Keep the explicit stale state on transient validation failures.
          // Publishing/reviewing always validates again on the server.
        }
      }
      return {
        status: "saved",
        revision: body.version ?? savedState.draftVersion ?? null,
        // An ambient save deliberately leaves pending local captures dirty.
        // It must stop there unless a later explicit request promotes them.
        needsFollowUp: savedState.isDirty && !pendingCapture,
      };
    } catch (error) {
      if (error.status === 401) {
        handleSessionExpired();
        return { status: "session_expired", needsFollowUp: false };
      }
      if (error.status === 409) {
        setAutosaveStatus("conflict");
        setConflict(true);
        return { status: "conflict", needsFollowUp: false };
      }
      setAutosaveStatus("error");
      setSaveError(error);
      return { status: "error", needsFollowUp: false };
    }
  }, [
    adminApiKey,
    draftVersion,
    handleSessionExpired,
    markSaved,
    resolvePendingLocalCaptures,
    setAutosaveStatus,
    setChecklist,
    setConflict,
    setSaveError,
    showroomId,
    showroomStoreId,
  ]);

  useEffect(() => {
    latestSaveOnceRef.current = saveOnce;
  }, [saveOnce]);
  const [saveCoordinator, setSaveCoordinator] = useState(null);
  useEffect(() => {
    setSaveCoordinator((current) => current ?? createSingleFlightSaveCoordinator({
      saveOnce: (options) => latestSaveOnceRef.current(options),
    }));
  }, []);

  async function saveDraft(showToast = true, { auto = false } = {}) {
    if (!saveCoordinator) return { status: "skipped", needsFollowUp: false };
    const result = await saveCoordinator({ auto });
    if (showToast && result.status === "saved") toast?.(t("toasts.showroomSaved"));
    return result;
  }

  async function reloadLatestDraft() {
    setConflictBusy(true);
    try {
      const editorData = await getShowroomEditorData(showroomId, adminApiKey);
      initEditor(showroomId, editorData.showroom, editorData.draft, editorData.checklist);
      setConflict(false);
      setAutosaveStatus("idle");
      recordShowroomEditorEvent("showroom_editor.recovery", { action: "reload", result: "succeeded" });
    } catch (error) {
      recordShowroomEditorEvent("showroom_editor.recovery", { action: "reload", result: "failed", reason: error?.status === 401 ? "session" : "request" });
      setSaveError(error);
    } finally {
      setConflictBusy(false);
    }
  }

  async function keepMyChanges() {
    setConflictBusy(true);
    try {
      const preflight = await resolvePendingLocalCaptures();
      if (!preflight.ok) return;
      const editorData = await getShowroomEditorData(showroomId, adminApiKey);
      const latestVersion = editorData.draft?.version ?? draftVersion;
      const dispatchedRevision = useShowroomEditorStore.getState().editRevision;
      const latestConfig = useShowroomEditorStore.getState().draftConfig;
      const body = await patchShowroomDraft(showroomStoreId, latestConfig, latestVersion, adminApiKey);
      markSaved(body, dispatchedRevision);
      setConflict(false);
      toast?.(t("toasts.yourChangesWereKept"));
      recordShowroomEditorEvent("showroom_editor.recovery", { action: "overwrite", result: "succeeded" });
    } catch (error) {
      recordShowroomEditorEvent("showroom_editor.recovery", { action: "overwrite", result: "failed", reason: error?.status === 401 ? "session" : "request" });
      if (error.status === 401) handleSessionExpired();
      else setSaveError(error);
    } finally {
      setConflictBusy(false);
    }
  }

  async function changeStatus(status) {
    if (operationInFlight.current) return false;
    operationInFlight.current = true;
    setPublishing(true);
    setSaveError(null);
    try {
      const updated = await setShowroomStatus(showroomId, status, adminApiKey);
      initEditor(showroomId, updated, updated.draft, useShowroomEditorStore.getState().checklist);
      toast?.(status === "DRAFT" ? t("toasts.showroomUnpublished") : status === "UNLISTED" ? t("toasts.showroomUnlisted") : t("toasts.showroomUpdated"));
      return true;
    } catch (error) {
      if (error.status === 401) handleSessionExpired();
      else if (!handleRevisionConflict(error)) setSaveError(error);
      return false;
    } finally {
      operationInFlight.current = false;
      setPublishing(false);
    }
  }

  async function restoreDraftRevision(revisionId) {
    if (operationInFlight.current || !revisionId || useShowroomEditorStore.getState().isDirty) return false;
    operationInFlight.current = true;
    setSaveError(null);
    try {
      const currentVersion = useShowroomEditorStore.getState().draftVersion;
      await restoreShowroomDraftRevision(showroomId, revisionId, currentVersion, adminApiKey);
      const editorData = await getShowroomEditorData(showroomId, adminApiKey);
      initEditor(showroomId, editorData.showroom, editorData.draft, editorData.checklist);
      toast?.(t("toasts.draftRevisionRestored"));
      return true;
    } catch (error) {
      if (error.status === 401) handleSessionExpired();
      else if (!handleRevisionConflict(error)) setSaveError(error);
      return false;
    } finally {
      operationInFlight.current = false;
    }
  }

  async function publish() {
    if (operationInFlight.current) return false;
    operationInFlight.current = true;
    setPublishing(true);
    setSaveError(null);
    const startedAt = performance.now();
    recordShowroomEditorEvent("showroom_editor.publish", { action: "attempted", result: "started" });
    try {
      if (useShowroomEditorStore.getState().isDirty) {
        const saveResult = await saveDraft(false);
        if (saveResult.status !== "saved") return false;
      }
      const validationState = useShowroomEditorStore.getState();
      const freshChecklist = await validateShowroomEditor(showroomId, adminApiKey);
      setChecklist(freshChecklist, {
        expectedEditRevision: validationState.editRevision,
        expectedDraftVersion: validationState.draftVersion,
      });
      recordShowroomEditorEvent("showroom_editor.validation", { source: "publish", result: freshChecklist.valid ? "succeeded" : "failed", reason: freshChecklist.valid ? "valid" : "invalid" });
      if (!freshChecklist.valid) {
        setSaveError(new Error(freshChecklist.errors.map((item) => item.message).join("; ")));
        return false;
      }
      const currentState = useShowroomEditorStore.getState();
      if (
        currentState.editRevision !== validationState.editRevision
        || String(currentState.draftVersion) !== String(validationState.draftVersion)
      ) return false;
      // Re-read after save/validate: publishing an earlier closure's revision
      // would turn a just-saved draft into a false 409 or, worse, be unsafe on
      // a legacy server that did not enforce the version.
      const currentVersion = useShowroomEditorStore.getState().draftVersion;
      const updated = await publishShowroomEditor(showroomId, currentVersion, adminApiKey);
      initEditor(showroomId, updated, updated.draft, freshChecklist);
      toast?.(t("toasts.showroomPublished"));
      recordShowroomEditorEvent("showroom_editor.publish", { action: "attempted", result: "succeeded" });
      recordShowroomEditorEvent("showroom_editor.task_duration", { action: "publish", result: "succeeded" }, performance.now() - startedAt);
      return true;
    } catch (error) {
      recordShowroomEditorEvent("showroom_editor.publish", { action: "attempted", result: "failed", reason: error?.status === 409 ? "conflict" : error?.status === 401 ? "session" : "request" });
      if (error.status === 401) handleSessionExpired();
      else if (!handleRevisionConflict(error)) setSaveError(error);
      return false;
    } finally {
      operationInFlight.current = false;
      setPublishing(false);
    }
  }

  async function submitForReview() {
    if (operationInFlight.current) return false;
    operationInFlight.current = true;
    setPublishing(true);
    setSaveError(null);
    try {
      if (useShowroomEditorStore.getState().isDirty) {
        const saveResult = await saveDraft(false);
        if (saveResult.status !== "saved") return false;
      }
      const validationState = useShowroomEditorStore.getState();
      const freshChecklist = await validateShowroomEditor(showroomId, adminApiKey);
      setChecklist(freshChecklist, {
        expectedEditRevision: validationState.editRevision,
        expectedDraftVersion: validationState.draftVersion,
      });
      if (!freshChecklist.valid) {
        setSaveError(new Error(freshChecklist.errors.map((item) => item.message).join("; ")));
        return false;
      }
      const currentState = useShowroomEditorStore.getState();
      if (
        currentState.editRevision !== validationState.editRevision
        || String(currentState.draftVersion) !== String(validationState.draftVersion)
      ) return false;
      const review = await submitShowroomReview(showroomId, undefined, adminApiKey);
      setReviews((prev) => [...prev, review]);
      toast?.(t("toasts.reviewSubmitted"));
      return true;
    } catch (error) {
      if (error.status === 401) handleSessionExpired();
      else if (!handleRevisionConflict(error)) setSaveError(error);
      return false;
    } finally {
      operationInFlight.current = false;
      setPublishing(false);
    }
  }

  return {
    saveDraft,
    handleSessionExpired,
    reloadLatestDraft,
    keepMyChanges,
    restoreDraftRevision,
    changeStatus,
    publish,
    submitForReview,
  };
}
