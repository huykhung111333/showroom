import { Component, useEffect } from "react";
import { Environment } from "@react-three/drei";
import { DefaultStudioEnvironment } from "./DefaultStudioEnvironment";

class ProductEnvironmentBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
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

export function ProductEnvironment({ background = false, backgroundBlurriness = 0.35, config, onError, onReady, resolution = 256 }) {
  const url = config?.hdrReady !== false ? config?.hdrPublicUrl : null;
  if (!url) return <DefaultStudioEnvironment />;
  return (
    <ProductEnvironmentBoundary key={url} onError={onError}>
      <Environment
        background={background}
        backgroundBlurriness={backgroundBlurriness}
        environmentIntensity={Number(config?.intensity ?? 1)}
        files={url}
        resolution={resolution}
      />
      <EnvironmentReadySignal onReady={onReady} />
    </ProductEnvironmentBoundary>
  );
}
