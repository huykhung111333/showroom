import { lazy, Suspense, useMemo } from "react";
import { resolveShowroomPostProcessing } from "./showroomPostProcessingPolicy";

const LazyPostProcessingPipeline = lazy(() => (
  import("./ShowroomPostProcessingPipeline.jsx")
    .then((module) => ({ default: module.ShowroomPostProcessingPipeline }))
));

export function ShowroomPostProcessing({
  effects,
  quality,
  transparentShadowMode,
}) {
  const settings = useMemo(
    () => resolveShowroomPostProcessing(effects, quality),
    [effects, quality],
  );
  if (!settings.enabled) return null;
  return (
    <Suspense fallback={null}>
      <LazyPostProcessingPipeline
        settings={settings}
        transparentShadowMode={transparentShadowMode}
      />
    </Suspense>
  );
}
