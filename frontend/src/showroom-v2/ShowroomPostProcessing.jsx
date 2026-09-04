import { Component, lazy, Suspense, useMemo } from "react";
import { resolveShowroomPostProcessing } from "./showroomPostProcessingPolicy";

const LazyPostProcessingPipeline = lazy(() => (
  import("./ShowroomPostProcessingPipeline.jsx")
    .then((module) => ({ default: module.ShowroomPostProcessingPipeline }))
));

class PostProcessingErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onFailure?.();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function ShowroomPostProcessing({
  active = true,
  effects,
  onFailure,
  onPrepared,
  quality,
  transparentShadowMode,
}) {
  const settings = useMemo(
    () => resolveShowroomPostProcessing(effects, quality),
    [effects, quality],
  );
  if (!active || !settings.enabled) return null;
  return (
    <PostProcessingErrorBoundary onFailure={onFailure}>
      <Suspense fallback={null}>
        <LazyPostProcessingPipeline
          onFailure={onFailure}
          onPrepared={onPrepared}
          settings={settings}
          transparentShadowMode={transparentShadowMode}
        />
      </Suspense>
    </PostProcessingErrorBoundary>
  );
}
