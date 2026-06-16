import {
  ArrowLeft,
  Box,
  ChevronLeft,
  Palette,
  Play,
  SunMedium,
} from "lucide-react";
import { useEffect } from "react";
import { IconButton } from "../components/ui/IconButton";
import { useShowroomStore } from "../stores/showroomStore";
import { EnvironmentSelector } from "./EnvironmentSelector";
import { FpsCounter } from "./FpsCounter";
import { FullscreenButton } from "./FullscreenButton";
import { HotspotVisibilityToggle } from "./HotspotVisibilityToggle";
import { NavigationModeToggle } from "./NavigationModeToggle";
import { ProductConfigurator } from "./ProductConfigurator";
import { ProductInfo } from "./ProductInfo";
import { ProductSelector } from "./ProductSelector";
import { ResetControls } from "./ResetControls";
import { ShareControls } from "./ShareControls";

export function ShowroomToolbar({ canvasRef }) {
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const isIntroActive = useShowroomStore((state) => state.isIntroActive);
  const isTourActive = useShowroomStore((state) => state.isTourActive);
  const selectedProductId = useShowroomStore((state) => state.selectedProductId);
  const products = useShowroomStore((state) => state.products);
  const startTour = useShowroomStore((state) => state.startTour);
  const clearHotspot = useShowroomStore((state) => state.clearHotspot);
  const focusedHotspot = useShowroomStore((state) => state.focusedHotspot);
  const tourStepCount = useShowroomStore(
    (state) => state.showroomConfig?.tourSteps.length ?? 0,
  );
  const inModal = useShowroomStore((state) => state.inModal);
  const selectedProduct = products.find((product) => product.id === selectedProductId);
  const inspectorHidden = cameraMode === "walk" || isIntroActive || isTourActive;
  const setCameraMode = useShowroomStore((state) => state.setCameraMode);
  const resetView = useShowroomStore((state) => state.resetView);
  const resetConfig = useShowroomStore((state) => state.resetConfig);
  const toggleHotspots = useShowroomStore((state) => state.toggleHotspots);
  const hotspotsVisible = useShowroomStore((state) => state.hotspotsVisible);
  const isFocusMode = cameraMode === "focus" && !isTourActive;

  useEffect(() => {
    function captureScreenshot() {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.toBlob((blob) => {
        if (!blob) return;
        const downloadUrl = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = downloadUrl;
        link.download = "showroom-product.png";
        link.click();
        URL.revokeObjectURL(downloadUrl);
      }, "image/png");
    }

    async function copyShareUrl() {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(window.location.href);
        return;
      }
      const input = document.createElement("textarea");
      input.value = window.location.href;
      input.setAttribute("readonly", "");
      input.style.position = "fixed";
      input.style.opacity = "0";
      document.body.appendChild(input);
      input.select();
      document.execCommand("copy");
      input.remove();
    }

    async function toggleFullscreen() {
      if (!document.fullscreenEnabled) return;
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      await document.documentElement.requestFullscreen();
    }

    function onKeyDown(event) {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)
      ) {
        return;
      }

      if (event.key === "Escape" && cameraMode === "focus") {
        clearHotspot();
        return;
      }

      if (event.key === "1") {
        setCameraMode("orbit");
      } else if (event.key === "2") {
        setCameraMode("studio");
      } else if (event.key === "3" && !inModal) {
        setCameraMode("walk");
      } else if (event.key.toLowerCase() === "h" && cameraMode !== "walk" && cameraMode !== "studio" && !isIntroActive && !isTourActive) {
        toggleHotspots();
      } else if (event.key.toLowerCase() === "r") {
        if (event.shiftKey) resetConfig();
        else resetView();
      } else if (event.key.toLowerCase() === "t" && tourStepCount > 0 && cameraMode !== "walk" && !isIntroActive && !isTourActive) {
        event.preventDefault();
        startTour();
      } else if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        toggleFullscreen().catch(() => {});
      } else if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        captureScreenshot();
      } else if (event.key.toLowerCase() === "c") {
        event.preventDefault();
        copyShareUrl().catch(() => {});
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cameraMode, canvasRef, clearHotspot, inModal, isIntroActive, isTourActive, resetConfig, resetView, setCameraMode, startTour, toggleHotspots, tourStepCount]);

  return (
    <>
      {!isIntroActive && !isTourActive && (
        <>
          <header className={`showroom-chrome${inModal ? " showroom-chrome--modal" : ""}`}>
            {!inModal && (
              <a
                className="showroom-back-link"
                href={`/products/${encodeURIComponent(selectedProductId ?? "")}`}
              >
                <ArrowLeft aria-hidden="true" />
                <span>Product details</span>
              </a>
            )}
            <div className="showroom-product-context">
              <Box aria-hidden="true" />
              <span>{selectedProduct?.name ?? "Interactive showroom"}</span>
            </div>
            <ProductSelector />
          </header>

          {isFocusMode && (
            <button
              type="button"
              className="focus-exit-chip"
              onClick={clearHotspot}
              aria-label="Exit hotspot focus (Escape)"
            >
              <ChevronLeft size={13} aria-hidden="true" />
              Exit focus
            </button>
          )}

          <section className={`showroom-dock${inModal ? " showroom-dock--modal" : ""}`} aria-label="Showroom controls">
            <div className="showroom-tool-cluster">
              <span className="showroom-tool-label">Mode</span>
              <NavigationModeToggle />
            </div>

            <div className="showroom-tool-cluster">
              <span className="showroom-tool-label">Actions</span>
              <div className="showroom-tool-row">
                {tourStepCount > 0 && cameraMode !== "walk" && (
                  <IconButton
                    type="button"
                    aria-label="Start guided tour"
                    tooltip="Start guided tour (T)"
                    data-shortcut="T"
                    variant="default"
                    onClick={startTour}
                  >
                    <Play aria-hidden="true" />
                  </IconButton>
                )}
                <HotspotVisibilityToggle compact />
                <ShareControls compact canvasRef={canvasRef} />
                <ResetControls compact />
                <FullscreenButton compact />
              </div>
              <div className="showroom-tool-hints" aria-hidden="true">
                <span>1 Product</span>
                <span>2 Isolate</span>
                {!inModal && <span>3 Walk</span>}
                {!inspectorHidden && hotspotsVisible && cameraMode !== "studio" && <span>H Hotspots</span>}
              </div>
            </div>
          </section>

          {!inspectorHidden && (
            <aside className={`showroom-inspector${inModal ? " showroom-inspector--modal" : ""}`} aria-label="Product controls">
              <section className="showroom-card">
                <div className="showroom-card-header">
                  <Palette aria-hidden="true" />
                  <span>Customize</span>
                </div>
                <ProductConfigurator />
              </section>

              <section className="showroom-card">
                <div className="showroom-card-header">
                  <SunMedium aria-hidden="true" />
                  <span>Environment</span>
                </div>
                <EnvironmentSelector />
              </section>

              <section className="showroom-card">
                <div className="showroom-card-header">
                  <Box aria-hidden="true" />
                  <span>Product Info</span>
                </div>
                <ProductInfo />
              </section>
            </aside>
          )}
        </>
      )}
    </>
  );
}
