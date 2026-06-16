import { useRef } from "react";
import { Scene } from "./app/Scene";
import { useProductShareUrl } from "./hooks/useProductShareUrl";
import { GuidedTourControls } from "./ui/GuidedTourControls";
import { ShowroomToolbar } from "./ui/ShowroomToolbar";
import { ShowroomLoadingOverlay } from "./ui/ShowroomLoadingOverlay";
import { useShowroomStore } from "./stores/showroomStore";

export default function App({ inModal = false }) {
  const canvasRef = useRef(null);
  const cameraMode = useShowroomStore((state) => state.cameraMode);

  useProductShareUrl();

  return (
    <main className={`showroom-app${inModal ? " showroom-app--modal" : ""}`}>
      <Scene
        inModal={inModal}
        onCanvasReady={(canvas) => {
          canvasRef.current = canvas;
        }}
      />
      <ShowroomToolbar canvasRef={canvasRef} />
      <GuidedTourControls showStartButton={false} />
      <ShowroomLoadingOverlay compact={inModal} />
    </main>
  );
}
