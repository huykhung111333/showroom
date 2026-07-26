import { useCallback, useEffect, useRef, useState } from "react";
import { createLocalCaptureRecord, createLocalCaptureRepository } from "../editor/localCaptureRepository";
import { promoteAllWithApiKey } from "../editor/promoteLocalAsset";
import { findPendingLocalCaptureIds } from "../../stores/mediaGallery.js";
import { useShowroomEditorStore } from "../../stores/useShowroomEditorStore";
import { upsertAsset } from "../showroomEditorHelpers";

/**
 * X3 (MAINT-001): local-capture/promotion saga extracted out of
 * ShowroomEditorPage.jsx, unchanged in behavior — see tasks/plan.md Phase 6
 * for the extraction notes and the characterization test
 * (frontend/tests/showroom-v2-editor.spec.js: "capturing the viewport as a
 * thumbnail: local storage can't promote it, so save is blocked with a
 * retryable failure banner") this was verified against.
 *
 * Called at the same relative position as the original inline code (after
 * config/store selectors and invalidateCanvas exist, before
 * useShowroomDraftActions — resolvePendingLocalCaptures is one of that
 * hook's parameters). captureRepoRef/promotionState moved down from their
 * original earlier declaration alongside it — nothing between the two
 * positions ever read either, confirmed by grepping the whole file before
 * moving.
 */
export function useLocalCapturePromotion({
  viewportRef,
  invalidateCanvas,
  config,
  showroomId,
  showroomMeta,
  adminApiKey,
  toast,
  t,
  setSaveError,
  setAssets,
  setThumbnailAsset,
  addGalleryImage,
  resolveLocalCapture,
}) {
  // Holds captured-viewport blobs locally (see localCaptureRepository.js) until a
  // save preflight promotes them to real uploaded Assets — never persisted across
  // reloads, only released on unmount.
  const captureRepoRef = useRef(null);
  // eslint-disable-next-line react-hooks/refs -- lazy ref-init, see the matching pre-existing pattern note in ShowroomEditorPage.jsx
  if (!captureRepoRef.current) captureRepoRef.current = createLocalCaptureRepository();
  // promotionState: null | { phase: "promoting"|"done", total, succeeded, failed: [{localId, error, assetId}] }
  const [promotionState, setPromotionState] = useState(null);

  useEffect(() => () => captureRepoRef.current?.revokeAll(), []);

  // Shared by both capture buttons (thumbnail + gallery) — grabs whatever the
  // editor viewport's WebGL canvas currently has drawn and stashes it LOCALLY
  // (see localCaptureRepository.js) instead of uploading it right away. A
  // capture that's never actually kept in the saved draft should never touch
  // R2/Postgres — see resolvePendingLocalCaptures for where the real upload
  // finally happens, right before the draft is saved. Callers decide what to do
  // with the placeholder (setThumbnailAsset vs addGalleryImage) so the two
  // buttons stay independent instead of one silently doing both.
  const captureViewportImage = useCallback(async (nameSuffix) => {
    const canvas = viewportRef.current?.querySelector?.("canvas");
    if (!canvas) {
      throw new Error(t("thumbnailPanel.captureCanvasMissing"));
    }
    invalidateCanvas();
    await waitForNextAnimationFrame();
    await waitForNextAnimationFrame();
    const blob = await canvasToBlob(canvas, "image/png", 0.92);
    const filename = `${config.slug || showroomId || "showroom"}-${nameSuffix}.png`;
    const displayName = `${config.name || showroomMeta?.name || showroomId || "Showroom"} ${nameSuffix}`;
    const localId = `local-capture-${crypto.randomUUID()}`;
    const record = captureRepoRef.current.save(createLocalCaptureRecord(localId, blob, filename));
    const placeholder = {
      id: localId,
      kind: "IMAGE",
      status: "LOCAL",
      publicUrl: record.objectUrl,
      metadata: { name: displayName },
    };
    // So ThumbnailPanel's `assets.find(a => a.id === thumbnailAssetId)` preview
    // lookup resolves immediately, same as for a real uploaded asset.
    setAssets((current) => upsertAsset(current, placeholder));
    return placeholder;
  }, [config.name, config.slug, invalidateCanvas, showroomId, showroomMeta?.name, setAssets, t, viewportRef]);

  const handleCaptureThumbnail = useCallback(async () => {
    try {
      const placeholder = await captureViewportImage("thumbnail");
      setThumbnailAsset(placeholder.id);
      toast?.(t("toasts.thumbnailCaptured"));
    } catch (error) {
      setSaveError(error);
    }
  }, [captureViewportImage, setSaveError, setThumbnailAsset, t, toast]);

  const handleCaptureGalleryImage = useCallback(async () => {
    try {
      const placeholder = await captureViewportImage("gallery-image");
      addGalleryImage(placeholder);
      toast?.(t("toasts.mediaImageCaptured"));
    } catch (error) {
      setSaveError(error);
    }
  }, [addGalleryImage, captureViewportImage, setSaveError, t, toast]);

  // Save preflight: finds every not-yet-uploaded local capture still referenced
  // by the draft (as thumbnailAssetId and/or a gallery item's assetId — a single
  // capture can be both, deduped via localIds), uploads each for real, and
  // rewrites the draft's references to the resulting Asset ids. Returns
  // { ok: true } when there was nothing to do or everything promoted; { ok:
  // false, failed } when at least one upload failed, in which case the caller
  // must not proceed to patchShowroomDraft (a local-* id would 400) — the
  // promotion banner's Retry button re-runs this same saga for just the
  // failures, reusing the partial assetId so a retry doesn't re-upload from
  // scratch.
  const resolvePendingLocalCaptures = useCallback(async (retryFailed) => {
    const store = useShowroomEditorStore.getState();
    let items;
    if (retryFailed) {
      items = retryFailed.map((f) => {
        const record = captureRepoRef.current?.get(f.localId);
        return record ? { localAsset: record, previousAssetId: f.assetId } : null;
      }).filter(Boolean);
    } else {
      const localIds = findPendingLocalCaptureIds(store.draftConfig);
      items = [...localIds].map((localId) => {
        const record = captureRepoRef.current?.get(localId);
        return record ? { localAsset: record } : null;
      }).filter(Boolean);
    }

    if (items.length === 0) return { ok: true };

    setPromotionState({ phase: "promoting", total: items.length, succeeded: 0, failed: [] });
    const results = await promoteAllWithApiKey(items, adminApiKey);
    const succeeded = results.filter((r) => !r.error);
    const failed = results.filter((r) => r.error);
    setPromotionState({ phase: "done", total: items.length, succeeded: succeeded.length, failed });

    for (const s of succeeded) {
      resolveLocalCapture(s.localId, s.result);
      setAssets((current) => upsertAsset(current.filter((a) => a.id !== s.localId), s.result));
      captureRepoRef.current?.delete(s.localId);
    }
    if (failed.length === 0) setPromotionState(null);

    return { ok: failed.length === 0, failed };
  }, [adminApiKey, resolveLocalCapture, setAssets]);

  return {
    promotionState,
    setPromotionState,
    handleCaptureThumbnail,
    handleCaptureGalleryImage,
    resolvePendingLocalCaptures,
  };
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Canvas capture failed."));
      }, type, quality);
    } catch (error) {
      reject(error);
    }
  });
}

function waitForNextAnimationFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}
