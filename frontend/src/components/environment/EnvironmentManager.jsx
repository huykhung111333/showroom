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
  ambientIntensity: 0.35,
  directionalIntensity: 0.75,
  directionalPosition: [3.5, 5, 4],
};

const DEFAULT_BACKGROUND_COLOR = "#f2f0eb";
const STUDIO_BACKGROUND_BLURRINESS = 0.62;
const STUDIO_ENVIRONMENT_INTENSITY = 1.35;

export function EnvironmentManager() {
  const selectedEnvironmentId = useShowroomStore(
    (state) => state.selectedEnvironmentId
  );
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const environment = getEnvironmentById(selectedEnvironmentId);

  if (cameraMode === "studio") {
    return <StudioEnvironment environment={environment} />;
  }

  if (!environment) {
    return <NeutralEnvironment />;
  }

  return (
    <>
      <EnvironmentBackground environment={environment} />
      <EnvironmentErrorBoundary
        key={`${environment.id}:${environment.hdrPath ?? "no-hdr"}`}
        environmentId={environment.id}
        fallback={<NeutralEnvironment />}
      >
        <>
          <Environment
            files={environment.hdrPath}
            environmentIntensity={environment.environmentIntensity}
            background={environment.backgroundMode !== "color"}
            backgroundBlurriness={
              environment.backgroundMode === "blurred-hdr"
                ? environment.backgroundBlurriness
                : 0
            }
          />
          <MainLights environment={environment} />
        </>
      </EnvironmentErrorBoundary>
    </>
  );
}

function NeutralEnvironment() {
  return (
    <>
      <color attach="background" args={[DEFAULT_BACKGROUND_COLOR]} />
      <MainLights environment={NEUTRAL_LIGHTING} />
    </>
  );
}

function StudioEnvironment({ environment }) {
  if (!environment?.hdrPath) {
    return (
      <>
        <color attach="background" args={["#eef0f2"]} />
        <MainLights environment={STUDIO_LIGHTING} />
      </>
    );
  }

  return (
    <>
      <EnvironmentErrorBoundary
        key={`studio:${environment.id}:${environment.hdrPath}`}
        environmentId={environment.id}
        fallback={
          <>
            <color attach="background" args={["#eef0f2"]} />
            <MainLights environment={STUDIO_LIGHTING} />
          </>
        }
      >
        <>
          <Environment
            files={environment.hdrPath}
            environmentIntensity={
              Math.max(
                environment.environmentIntensity ?? 1,
                STUDIO_ENVIRONMENT_INTENSITY,
              )
            }
            background
            backgroundBlurriness={STUDIO_BACKGROUND_BLURRINESS}
          />
          <MainLights environment={STUDIO_LIGHTING} />
        </>
      </EnvironmentErrorBoundary>
    </>
  );
}

function EnvironmentBackground({ environment }) {
  if (environment.backgroundMode !== "color") {
    return null;
  }

  return (
    <color
      attach="background"
      args={[environment.backgroundColor ?? DEFAULT_BACKGROUND_COLOR]}
    />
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
