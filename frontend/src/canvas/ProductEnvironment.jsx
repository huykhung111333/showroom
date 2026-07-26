import { Component, Suspense, useEffect } from "react";
import { Environment, useEnvironment } from "@react-three/drei";
import { DefaultStudioEnvironment } from "./DefaultStudioEnvironment";
import { withRetryCacheBuster } from "../scene-preparation/resourceRetryUrl";

/**
 * Clears drei's HDR loader cache entry for `url` so a retry of the same URL
 * re-fetches instead of reusing an entry that never settled or errored.
 * Mirrors `useGLTF.clear(url)`, used the same way for models.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function clearProductEnvironmentCache(url) {
  if (!url) return;
  useEnvironment.clear?.({ files: url });
}

class ProductEnvironmentBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    clearProductEnvironmentCache(this.props.url);
    this.props.onError?.(error);
  }

  render() {
    return this.state.failed ? <DefaultStudioEnvironment /> : this.props.children;
  }
}

function EnvironmentReadySignal({ onReady }) {
  useEffect(() => { onReady?.(); }, [onReady]);
  return null;
}

/**
 * HDR is a non-fatal resource (A2): it always has its own local Suspense
 * boundary here so a stuck or rejected HDR request can never suspend or
 * unmount an unrelated sibling (camera controller, model, renderer-
 * preparation bridge) — only this component's own subtree falls back to
 * Default Studio. `timedOut` lets the owning lifecycle controller force
 * that fallback directly once its HDR budget elapses, without waiting on
 * React Suspense (which has no concept of "give up after N seconds").
 */
export function ProductEnvironment({
  background = false, backgroundBlurriness = 0.35, config, onError, onReady, resolution = 256, retryToken = 0, timedOut = false,
}) {
  const url = config?.hdrReady !== false ? config?.hdrPublicUrl : null;
  if (!url || timedOut) return <DefaultStudioEnvironment />;
  // A retry must target a URL THREE.js's FileLoader has never seen before —
  // its own per-URL in-flight-request map has no public way to clear a
  // request that never settled (see resourceRetryUrl.js) — so a retry
  // fetches a cache-busted variant of the same asset instead of the bare URL.
  const fetchUrl = withRetryCacheBuster(url, retryToken);
  return (
    <Suspense fallback={<DefaultStudioEnvironment />}>
      <ProductEnvironmentBoundary key={`${url}:${retryToken}`} onError={onError} url={fetchUrl}>
        <Environment
          background={background}
          backgroundBlurriness={backgroundBlurriness}
          environmentIntensity={Number(config?.intensity ?? 1)}
          files={fetchUrl}
          resolution={resolution}
        />
        <EnvironmentReadySignal onReady={onReady} />
      </ProductEnvironmentBoundary>
    </Suspense>
  );
}
