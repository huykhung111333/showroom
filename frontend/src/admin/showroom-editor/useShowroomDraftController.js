import { useState } from "react";
import {
  getShowroomEditorData,
  patchShowroomDraft,
  publishShowroomEditor,
  setShowroomStatus,
  submitShowroomReview,
  validateShowroomEditor,
} from "../adminApi";
import { hasPendingLocalCaptures } from "../../stores/mediaGallery.js";
import { recoveryKey } from "../showroomEditorHelpers";
import { useShowroomEditorStore } from "../../stores/useShowroomEditorStore";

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
  const checklist = useShowroomEditorStore((state) => state.checklist);
  const isDirty = useShowroomEditorStore((state) => state.isDirty);
  const initEditor = useShowroomEditorStore((state) => state.init);
  const markSaved = useShowroomEditorStore((state) => state.markSaved);
  const setChecklist = useShowroomEditorStore((state) => state.setChecklist);
  const setAutosaveStatus = useShowroomEditorStore((state) => state.setAutosaveStatus);

  // Persist the in-memory draft before the session-expiry prompt so nothing is
  // lost when the operator re-authenticates.
  function handleSessionExpired() {
    try {
      window.sessionStorage.setItem(
        recoveryKey(showroomId),
        JSON.stringify(useShowroomEditorStore.getState().draftConfig),
      );
    } catch {
      // Best effort; the store keeps the draft in memory regardless.
    }
    setSessionExpired(true);
  }

  // `auto: true` marks the ambient autosave timer specifically (the
  // isDirty-watching useEffect in ShowroomEditorPage.jsx) — every other
  // caller (Save button, Publish, Submit for review, Retry-promotion) is a
  // deliberate user action and must keep the default `auto: false`, which
  // always fully promotes a pending capture. Autosave, by contrast, must
  // never silently upload a capture the visitor hasn't committed to (a
  // captured image only stays local for ~1.2s otherwise, which is too
  // short to matter for "try a few angles, keep one").
  async function saveDraft(showToast = true, { auto = false } = {}) {
    if (!showroomStoreId) return false;
    // Never let two PATCHes for this draft be in flight at once — an
    // in-flight autosave (which may be about to send reverted capture
    // fields) racing an explicit Save (sending the real, promoted fields)
    // could otherwise land out of order and stomp the real value back to
    // the reverted one.
    if (useShowroomEditorStore.getState().autosaveStatus === "saving") return false;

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
      if (!preflight.ok) return false;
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
      // `saveDraft` is retained by the autosave timer. Reading the version from
      // the store at dispatch prevents that timer from reusing the revision
      // captured by an earlier render after a previous save has succeeded.
      const currentDraftVersion = useShowroomEditorStore.getState().draftVersion;
      const body = await patchShowroomDraft(showroomStoreId, bodyConfig, currentDraftVersion, adminApiKey);
      markSaved(body, dispatchedRevision, { preserveDraftConfig: pendingCapture });
      if (showToast) toast?.(t("toasts.showroomSaved"));
      return true;
    } catch (error) {
      if (error.status === 401) {
        handleSessionExpired();
        return false;
      }
      if (error.status === 409) {
        setAutosaveStatus("conflict");
        setConflict(true);
        return false;
      }
      setAutosaveStatus("error");
      setSaveError(error);
      return false;
    }
  }

  async function reloadLatestDraft() {
    setConflictBusy(true);
    try {
      const editorData = await getShowroomEditorData(showroomId, adminApiKey);
      initEditor(showroomId, editorData.showroom, editorData.draft, editorData.checklist);
      setConflict(false);
      setAutosaveStatus("idle");
    } catch (error) {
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
      const latestVersion = editorData.draft?.version ?? useShowroomEditorStore.getState().draftVersion;
      const dispatchedRevision = useShowroomEditorStore.getState().editRevision;
      const latestConfig = useShowroomEditorStore.getState().draftConfig;
      const body = await patchShowroomDraft(showroomStoreId, latestConfig, latestVersion, adminApiKey);
      markSaved(body, dispatchedRevision);
      setConflict(false);
      toast?.(t("toasts.yourChangesWereKept"));
    } catch (error) {
      if (error.status === 401) handleSessionExpired();
      else setSaveError(error);
    } finally {
      setConflictBusy(false);
    }
  }

  async function changeStatus(status) {
    setPublishing(true);
    setSaveError(null);
    try {
      const updated = await setShowroomStatus(showroomId, status, adminApiKey);
      initEditor(showroomId, updated, updated.draft, checklist);
      toast?.(status === "DRAFT" ? t("toasts.showroomUnpublished") : status === "UNLISTED" ? t("toasts.showroomUnlisted") : t("toasts.showroomUpdated"));
    } catch (error) {
      if (error.status === 401) handleSessionExpired();
      else setSaveError(error);
    } finally {
      setPublishing(false);
    }
  }

  async function publish() {
    setPublishing(true);
    setSaveError(null);
    try {
      if (isDirty && !(await saveDraft(false))) return;
      const freshChecklist = await validateShowroomEditor(showroomId, adminApiKey);
      setChecklist(freshChecklist);
      if (!freshChecklist.valid) {
        setSaveError(new Error(freshChecklist.errors.map((item) => item.message).join("; ")));
        return;
      }
      const updated = await publishShowroomEditor(showroomId, adminApiKey);
      initEditor(showroomId, updated, updated.draft, freshChecklist);
      toast?.(t("toasts.showroomPublished"));
    } catch (error) {
      if (error.status === 401) handleSessionExpired();
      else setSaveError(error);
    } finally {
      setPublishing(false);
    }
  }

  async function submitForReview() {
    setPublishing(true);
    setSaveError(null);
    try {
      if (isDirty && !(await saveDraft(false))) return;
      const freshChecklist = await validateShowroomEditor(showroomId, adminApiKey);
      setChecklist(freshChecklist);
      if (!freshChecklist.valid) {
        setSaveError(new Error(freshChecklist.errors.map((item) => item.message).join("; ")));
        return;
      }
      const review = await submitShowroomReview(showroomId, undefined, adminApiKey);
      setReviews((prev) => [...prev, review]);
      toast?.(t("toasts.reviewSubmitted"));
    } catch (error) {
      if (error.status === 401) handleSessionExpired();
      else setSaveError(error);
    } finally {
      setPublishing(false);
    }
  }

  return {
    saveDraft,
    handleSessionExpired,
    reloadLatestDraft,
    keepMyChanges,
    changeStatus,
    publish,
    submitForReview,
  };
}
