import { useRef } from "react";
import { Scene } from "./app/Scene";
import { useProductShareUrl } from "./hooks/useProductShareUrl";
import { EnvironmentSelector } from "./ui/EnvironmentSelector";
import { FpsCounter } from "./ui/FpsCounter";
import { FullscreenButton } from "./ui/FullscreenButton";
import { GuidedTourControls } from "./ui/GuidedTourControls";
import { HotspotVisibilityToggle } from "./ui/HotspotVisibilityToggle";
import { NavigationModeToggle } from "./ui/NavigationModeToggle";
import { ProductConfigurator } from "./ui/ProductConfigurator";
import { ProductInfo } from "./ui/ProductInfo";
import { ProductSelector } from "./ui/ProductSelector";
import { ResetControls } from "./ui/ResetControls";
import { ShareControls } from "./ui/ShareControls";
import { ShowroomLoadingOverlay } from "./ui/ShowroomLoadingOverlay";

export default function App() {
  const canvasRef = useRef(null);

  useProductShareUrl();

  return (
    <main className="showroom-app">
      <Scene onCanvasReady={(canvas) => {
        canvasRef.current = canvas;
      }} />
      <FpsCounter />
      <ProductSelector />
      <NavigationModeToggle />
      <EnvironmentSelector />
      <FullscreenButton />
      <HotspotVisibilityToggle />
      <ShareControls canvasRef={canvasRef} />
      <ResetControls />
      <GuidedTourControls />
      <ProductConfigurator />
      <ProductInfo />
      <ShowroomLoadingOverlay />
    </main>
  );
}
