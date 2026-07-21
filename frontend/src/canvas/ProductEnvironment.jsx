import { Component } from "react";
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

  render() {
    return this.state.failed ? <DefaultStudioEnvironment /> : this.props.children;
  }
}

export function ProductEnvironment({ background = false, backgroundBlurriness = 0.35, config }) {
  const url = config?.hdrReady !== false ? config?.hdrPublicUrl : null;
  if (!url) return <DefaultStudioEnvironment />;
  return (
    <ProductEnvironmentBoundary key={url}>
      <Environment
        background={background}
        backgroundBlurriness={backgroundBlurriness}
        environmentIntensity={Number(config?.intensity ?? 1)}
        files={url}
      />
    </ProductEnvironmentBoundary>
  );
}
