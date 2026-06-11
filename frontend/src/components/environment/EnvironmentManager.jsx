import { Environment } from "@react-three/drei";
import { Component } from "react";
import { getEnvironmentById } from "../../config/environmentConfig";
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
    return <MainLights environment={NEUTRAL_LIGHTING} />;
  }

  return (
    <EnvironmentErrorBoundary
      key={`${environment.id}:${environment.hdrPath ?? "no-hdr"}`}
      environmentId={environment.id}
      fallback={<MainLights environment={NEUTRAL_LIGHTING} />}
    >
      <>
        {/*
          HDR loader failures should not take down the whole canvas.
          We fall back to neutral lights instead of keeping a broken Environment mounted.
        */}
        <Environment files={environment.hdrPath} background />
        <MainLights environment={environment} />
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
    console.error("HDR environment failed to load. Falling back to neutral lights.", error);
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
