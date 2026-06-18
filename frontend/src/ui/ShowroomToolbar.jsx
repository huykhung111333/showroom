import { useState } from "react";
import {
  ArrowLeft,
  Box,
  Info,
  Palette,
  Play,
  Share2,
  SlidersHorizontal,
  SunMedium,
  X,
} from "lucide-react";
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

const PANELS = {
  info: { label: "Product information", icon: Info },
  customize: { label: "Customize product", icon: Palette },
  environment: { label: "Environment", icon: SunMedium },
  share: { label: "Capture and share", icon: Share2 },
  controls: { label: "Showroom controls", icon: SlidersHorizontal },
};

export function ShowroomToolbar({ canvasRef }) {
  const [activePanel, setActivePanel] = useState(null);
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const clearHotspot = useShowroomStore((state) => state.clearHotspot);
  const inModal = useShowroomStore((state) => state.inModal);
  const isIntroActive = useShowroomStore((state) => state.isIntroActive);
  const isTourActive = useShowroomStore((state) => state.isTourActive);
  const selectedHotspot = useShowroomStore((state) => state.selectedHotspot);
  const selectedProductId = useShowroomStore((state) => state.selectedProductId);
  const products = useShowroomStore((state) => state.products);
  const startTour = useShowroomStore((state) => state.startTour);
  const tourStepCount = useShowroomStore(
    (state) => state.showroomConfig?.tourSteps.length ?? 0,
  );
  const selectedProduct = products.find((product) => product.id === selectedProductId);
  const interactivePanelsDisabled = cameraMode === "walk" || isIntroActive || isTourActive;
  const visiblePanel = interactivePanelsDisabled
    ? null
    : selectedHotspot
      ? "info"
      : activePanel;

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

          <nav className="showroom-toolbar" aria-label="Showroom actions">
            <ToolbarButton
              active={visiblePanel === "info"}
              disabled={interactivePanelsDisabled}
              icon={Info}
              label="Product information"
              onClick={() => togglePanel("info")}
            />
            <ToolbarButton
              active={visiblePanel === "customize"}
              disabled={interactivePanelsDisabled}
              icon={Palette}
              label="Customize product"
              onClick={() => togglePanel("customize")}
            />
            <ToolbarButton
              disabled={interactivePanelsDisabled || tourStepCount === 0}
              icon={Play}
              label="Start guided tour"
              onClick={() => {
                setActivePanel(null);
                startTour();
              }}
            />
            <ToolbarButton
              active={visiblePanel === "environment"}
              disabled={interactivePanelsDisabled}
              icon={SunMedium}
              label="Environment"
              onClick={() => togglePanel("environment")}
            />
            <ToolbarButton
              active={visiblePanel === "share"}
              icon={Share2}
              label="Capture and share"
              onClick={() => togglePanel("share")}
            />
            <ToolbarButton
              active={visiblePanel === "controls"}
              icon={SlidersHorizontal}
              label="Showroom controls"
              onClick={() => togglePanel("controls")}
            />
          </nav>
        </>
      )}

      {visiblePanel && (
        <aside className="showroom-panel" aria-label={PANELS[visiblePanel].label}>
          <div className="showroom-panel-header">
            <div>
              {(() => {
                const PanelIcon = PANELS[visiblePanel].icon;
                return <PanelIcon aria-hidden="true" />;
              })()}
              <span>{PANELS[visiblePanel].label}</span>
            </div>
            <IconButton
              aria-label={`Close ${PANELS[visiblePanel].label.toLowerCase()}`}
              className="showroom-panel-close"
              size="sm"
              tooltip="Close panel"
              variant="ghost"
              onClick={closePanel}
            >
              <X aria-hidden="true" />
            </IconButton>
          </div>
          <div className="showroom-panel-body">
            {visiblePanel === "info" && <ProductInfo />}
            {visiblePanel === "customize" && <ProductConfigurator />}
            {visiblePanel === "environment" && <EnvironmentSelector />}
            {visiblePanel === "share" && <ShareControls canvasRef={canvasRef} />}
            {visiblePanel === "controls" && (
              <div className="showroom-control-stack">
                <NavigationModeToggle />
                <HotspotVisibilityToggle />
                <ResetControls />
                <FullscreenButton />
                <FpsCounter />
              </div>
            )}
          </div>
        </aside>
      )}
    </>
  );

  function togglePanel(panel) {
    if (selectedHotspot && panel === "info") {
      clearHotspot();
      setActivePanel(null);
      return;
    }
    if (selectedHotspot && panel !== "info") {
      clearHotspot();
    }
    setActivePanel((current) => current === panel ? null : panel);
  }

  function closePanel() {
    if (visiblePanel === "info" && selectedHotspot) {
      clearHotspot();
    }
    setActivePanel(null);
  }
}

function ToolbarButton({ active = false, disabled = false, icon: Icon, label, onClick }) {
  return (
    <IconButton
      aria-label={label}
      aria-pressed={active}
      className={`showroom-toolbar-button${active ? " is-active" : ""}`}
      disabled={disabled}
      size="md"
      tooltip={label}
      variant="ghost"
      onClick={onClick}
    >
      <Icon aria-hidden="true" />
    </IconButton>
  );
}
