import { useEnvironment, useGLTF, useTexture } from "@react-three/drei";
import { useCallback, useMemo, useState } from "react";
import { useShowroomSceneLifecycle } from "../../quality/useShowroomSceneLifecycle";
import { withRetryCacheBuster } from "../../scene-preparation/resourceRetryUrl";
import { uniqueVisibleModelUrls } from "../../showroom-v2/scenePerformance";

const EMPTY_PROGRESS = Object.freeze({
  active: false,
  errors: [],
  item: "",
  loaded: 0,
  progress: 100,
  total: 0,
});

/**
 * Generation-scoped resource lifecycle for the authoring canvas. It keeps
 * retry cache-busters, model completion, HDR degradation, and renderer warmup
 * together, without owning camera or editor-domain state.
 */
export function useShowroomSceneResources({
  canvasPlacements,
  onInvalidate,
  onReady,
  onRetry,
  sceneConfig,
  showroomId,
}) {
  const [resourceProgressState, setResourceProgressState] = useState({
    generation: null,
    ...EMPTY_PROGRESS,
  });
  const [loadedModelsState, setLoadedModelsState] = useState({ generation: null, urls: [] });
  const [warmedUpGeneration, setWarmedUpGeneration] = useState(null);

  const sourceModelUrls = useMemo(() => uniqueVisibleModelUrls(canvasPlacements), [canvasPlacements]);
  const sourceEnvironmentUrl = sceneConfig.environmentConfig?.hdrReady === false
    ? null
    : sceneConfig.environmentConfig?.hdrPublicUrl ?? null;
  const sceneManifest = useMemo(() => [
    ...sourceModelUrls.map((url, index) => ({ id: `model:${index}`, url, required: true, canDegrade: false })),
    ...(sourceEnvironmentUrl ? [{ id: "environment", url: sourceEnvironmentUrl, required: true, canDegrade: true }] : []),
  ], [sourceEnvironmentUrl, sourceModelUrls]);
  const sceneGeneration = useMemo(
    () => `${showroomId}:${JSON.stringify(sceneManifest.map((item) => [item.id, item.url]))}`,
    [sceneManifest, showroomId],
  );
  const lifecycle = useShowroomSceneLifecycle({
    generation: sceneGeneration,
    manifest: sceneManifest,
    timeouts: Object.fromEntries(sceneManifest.map((item) => [item.id, item.id === "environment" ? 12_000 : 30_000])),
  });
  const lifecycleState = lifecycle.state;
  const resourceProgress = useMemo(
    () => resourceProgressState.generation === sceneGeneration
      ? resourceProgressState
      : EMPTY_PROGRESS,
    [resourceProgressState, sceneGeneration],
  );
  const loadedModelUrls = useMemo(
    () => loadedModelsState.generation === sceneGeneration ? loadedModelsState.urls : [],
    [loadedModelsState, sceneGeneration],
  );
  const warmedUp = warmedUpGeneration === sceneGeneration;
  const resourceIdBySourceUrl = useMemo(
    () => new Map(sceneManifest.map((item) => [item.url, item.id])),
    [sceneManifest],
  );
  const runtimePlacements = useMemo(() => canvasPlacements.map((placement) => {
    const sourceUrl = placement.modelUrl || placement.asset?.publicUrl || null;
    const resourceId = sourceUrl ? resourceIdBySourceUrl.get(sourceUrl) : null;
    const attempt = resourceId ? lifecycleState.attempts[resourceId] ?? 0 : 0;
    if (!sourceUrl || attempt === 0) return placement;
    const retryUrl = withRetryCacheBuster(sourceUrl, attempt);
    return {
      ...placement,
      modelUrl: retryUrl,
      asset: placement.asset ? { ...placement.asset, publicUrl: retryUrl } : placement.asset,
    };
  }), [canvasPlacements, lifecycleState.attempts, resourceIdBySourceUrl]);
  const runtimeEnvironmentUrl = sourceEnvironmentUrl
    ? withRetryCacheBuster(sourceEnvironmentUrl, lifecycleState.attempts.environment ?? 0)
    : null;
  // A failed/timed-out HDR must not keep a suspense promise alive forever.
  // The runtime temporarily falls back to the studio environment and preserves
  // the source identity so retry still targets the same asset.
  const environmentUnavailable = ["failed", "timed_out"].includes(lifecycleState.resources.environment);
  const runtimeSceneConfig = useMemo(() => ({
    ...sceneConfig,
    environmentConfig: {
      ...sceneConfig.environmentConfig,
      hdrReady: environmentUnavailable ? false : sceneConfig.environmentConfig?.hdrReady,
      hdrPublicUrl: environmentUnavailable ? null : runtimeEnvironmentUrl,
    },
  }), [environmentUnavailable, runtimeEnvironmentUrl, sceneConfig]);
  const expectedModelUrls = useMemo(() => uniqueVisibleModelUrls(runtimePlacements), [runtimePlacements]);
  const resourceIdByRuntimeUrl = useMemo(() => {
    const ids = new Map();
    for (const sourceUrl of sourceModelUrls) {
      const id = resourceIdBySourceUrl.get(sourceUrl);
      ids.set(withRetryCacheBuster(sourceUrl, lifecycleState.attempts[id] ?? 0), id);
    }
    if (sourceEnvironmentUrl) ids.set(runtimeEnvironmentUrl, "environment");
    return ids;
  }, [lifecycleState.attempts, resourceIdBySourceUrl, runtimeEnvironmentUrl, sourceEnvironmentUrl, sourceModelUrls]);
  const loadedModelUrlSet = useMemo(() => new Set(loadedModelUrls), [loadedModelUrls]);
  const loadedCriticalAssets = expectedModelUrls.filter((url) => loadedModelUrlSet.has(url)).length;
  const hasUnreportedModelLoads = expectedModelUrls.length > 0 && loadedCriticalAssets < expectedModelUrls.length;
  const assetLoading = hasUnreportedModelLoads && resourceProgress.active;
  const hasTrackedResources = sceneManifest.length > 0;
  const lifecycleLoading = hasTrackedResources && ["loading", "assembled"].includes(lifecycleState.status);
  const lifecycleFailed = hasTrackedResources && lifecycleState.status === "failed";
  // `useProgress().active` can remain true after Drei has delivered every
  // tracked resource. It is only a display signal, not a readiness contract:
  // waiting on it here prevents SceneWarmupBridge from running, while warm-up
  // is itself required to set `warmedUp`. Keep readiness based on the scoped
  // lifecycle and the model load reports instead.
  const combinedLoading = lifecycleLoading || assetLoading;
  const sceneReady = !hasTrackedResources || (warmedUp && !combinedLoading && !lifecycleFailed);
  const loadingPercent = expectedModelUrls.length > 0
    ? Math.min(100, Math.round((loadedCriticalAssets / expectedModelUrls.length) * 100))
    : Math.round(resourceProgress.progress ?? 100);

  const handleResourceProgress = useCallback((progress) => {
    setResourceProgressState((current) => {
      const next = { generation: sceneGeneration, ...progress };
      const sameErrors = current.errors.length === next.errors.length
        && current.errors.every((error, index) => error === next.errors[index]);
      if (
        current.generation === next.generation
        && current.active === next.active
        && current.item === next.item
        && current.loaded === next.loaded
        && current.progress === next.progress
        && current.total === next.total
        && sameErrors
      ) return current;
      return next;
    });
  }, [sceneGeneration]);

  const handlePlacementModelLoad = useCallback((url) => {
    if (url) {
      setLoadedModelsState((current) => {
        const urls = current.generation === sceneGeneration ? current.urls : [];
        if (current.generation === sceneGeneration && urls.includes(url)) return current;
        return { generation: sceneGeneration, urls: [...urls, url] };
      });
      const resourceId = resourceIdByRuntimeUrl.get(url);
      if (resourceId) lifecycle.reportResourceReady(resourceId);
    }
    onInvalidate?.();
  }, [lifecycle, onInvalidate, resourceIdByRuntimeUrl, sceneGeneration]);

  const handlePlacementModelError = useCallback((url) => {
    const resourceId = resourceIdByRuntimeUrl.get(url);
    if (resourceId) lifecycle.reportResourceFailed(resourceId, "model_load_failed");
    onInvalidate?.();
  }, [lifecycle, onInvalidate, resourceIdByRuntimeUrl]);

  const handleEnvironmentLoad = useCallback((url) => {
    if (url === runtimeEnvironmentUrl) lifecycle.reportResourceReady("environment");
  }, [lifecycle, runtimeEnvironmentUrl]);

  const handleEnvironmentError = useCallback((url) => {
    if (url === runtimeEnvironmentUrl) lifecycle.reportResourceFailed("environment", "environment_load_failed");
  }, [lifecycle, runtimeEnvironmentUrl]);

  const handleSceneReady = useCallback(() => {
    setWarmedUpGeneration((current) => current === sceneGeneration ? current : sceneGeneration);
    if (hasTrackedResources) lifecycle.completeRendererPreparation("ready");
    onReady?.();
  }, [hasTrackedResources, lifecycle, onReady, sceneGeneration]);

  const retryFailedSceneAssets = useCallback(() => {
    onRetry?.();
    for (const [resourceId, status] of Object.entries(lifecycleState.resources)) {
      if (!["failed", "timed_out"].includes(status)) continue;
      const sourceUrl = sceneManifest.find((item) => item.id === resourceId)?.url;
      if (resourceId === "environment") useEnvironment.clear?.(sourceUrl);
      else {
        useGLTF.clear?.(sourceUrl);
        useTexture.clear?.(sourceUrl);
      }
      lifecycle.retryResource(resourceId);
    }
    setLoadedModelsState({ generation: sceneGeneration, urls: [] });
    setResourceProgressState({ generation: sceneGeneration, ...EMPTY_PROGRESS, progress: 0 });
    setWarmedUpGeneration(null);
    onInvalidate?.();
  }, [lifecycle, lifecycleState.resources, onInvalidate, onRetry, sceneGeneration, sceneManifest]);

  return {
    combinedLoading,
    expectedModelUrls,
    handleEnvironmentError,
    handleEnvironmentLoad,
    handlePlacementModelError,
    handlePlacementModelLoad,
    handleResourceProgress,
    handleSceneReady,
    lifecycle,
    lifecycleFailed,
    lifecycleState,
    loadedCriticalAssets,
    loadingPercent,
    resourceProgress,
    retryFailedSceneAssets,
    runtimePlacements,
    runtimeSceneConfig,
    sceneGeneration,
    sceneManifest,
    sceneReady,
  };
}
