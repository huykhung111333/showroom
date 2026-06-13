import { Environment } from "@react-three/drei";
import { Component } from "react";
import {
  FALLBACK_HDR_PATH,
  getEnvironmentById,
} from "../../config/environmentConfig";
import { captureAssetLoadError } from "../../monitoring";
import { useShowroomStore } from "../../stores/showroomStore";
import { MainLights } from "../lighting/MainLights";

const NEUTRAL_LIGHTING = {
  ambientIntensity: 0.7,
  directionalIntensity: 1,
  directionalPosition: [4, 6, 4],
};

export function EnvironmentManager() {
  const selectedEnvironmentId = useShowroomStore(
    (state) => state.selectedEnvironmentId
  );
  const environment = getEnvironmentById(selectedEnvironmentId);

  if (!environment) {
    return <DuskFallback />;
  }

  return (
    <EnvironmentErrorBoundary
      key={`${environment.id}:${environment.hdrPath ?? "no-hdr"}`}
      environmentId={environment.id}
      fallback={<DuskFallback />}
    >
      <>
        <Environment files={environment.hdrPath} background />
        <MainLights environment={environment} />
      </>
    </EnvironmentErrorBoundary>
  );
}

function DuskFallback() {
  return (
    <EnvironmentErrorBoundary
      environmentId="dusk-fallback"
      fallback={<MainLights environment={NEUTRAL_LIGHTING} />}
    >
      <>
        <Environment files={FALLBACK_HDR_PATH} background />
        <MainLights environment={NEUTRAL_LIGHTING} />
      </>
    </EnvironmentErrorBoundary>
  );
}

class EnvironmentErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    console.error(
      `HDR load failed for environment "${this.props.environmentId}".`,
      error,
    );
    captureAssetLoadError(error, "hdr", {
      environment_id: this.props.environmentId,
    });
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }

    return this.props.children;
  }
}
