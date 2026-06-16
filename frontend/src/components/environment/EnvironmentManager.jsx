import { Environment } from "@react-three/drei";
import { Component } from "react";
import { getEnvironmentById } from "../../config/environmentConfig";
import { captureAssetLoadError } from "../../monitoring";
import { useShowroomStore } from "../../stores/showroomStore";
import { MainLights } from "../lighting/MainLights";

const NEUTRAL_LIGHTING = {
  ambientIntensity: 0.55,
  directionalIntensity: 0.85,
  directionalPosition: [4, 6, 4],
};

const STUDIO_LIGHTING = {
  ambientIntensity: 0.4,
  directionalIntensity: 1.1,
  directionalPosition: [3, 5, 3],
};

export function EnvironmentManager() {
  const selectedEnvironmentId = useShowroomStore(
    (state) => state.selectedEnvironmentId
  );
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const environment = getEnvironmentById(selectedEnvironmentId);

  if (cameraMode === "studio") {
    return <StudioEnvironment />;
  }

  if (!environment) {
    return <NeutralEnvironment />;
  }

  return (
    <>
      <color attach="background" args={["#f2f0eb"]} />
      <EnvironmentErrorBoundary
        key={`${environment.id}:${environment.hdrPath ?? "no-hdr"}`}
        environmentId={environment.id}
        fallback={<NeutralEnvironment />}
      >
        <>
          <Environment files={environment.hdrPath} />
          <MainLights environment={environment} />
        </>
      </EnvironmentErrorBoundary>
    </>
  );
}

function NeutralEnvironment() {
  return (
    <>
      <color attach="background" args={["#f2f0eb"]} />
      <MainLights environment={NEUTRAL_LIGHTING} />
    </>
  );
}

function StudioEnvironment() {
  return (
    <>
      <color attach="background" args={["#ffffff"]} />
      <MainLights environment={STUDIO_LIGHTING} />
    </>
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
