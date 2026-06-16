import { useEffect } from "react";
import { Maximize, Minimize } from "lucide-react";
import { IconButton } from "../components/ui/IconButton";
import { useShowroomStore } from "../stores/showroomStore";

export function FullscreenButton({ compact = false }) {
  const isFullscreen = useShowroomStore((state) => state.isFullscreen);
  const setFullscreen = useShowroomStore((state) => state.setFullscreen);

  useEffect(() => {
    function handleFullscreenChange() {
      setFullscreen(Boolean(document.fullscreenElement));
    }

    handleFullscreenChange();
    document.addEventListener("fullscreenchange", handleFullscreenChange);

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
    };
  }, [setFullscreen]);

  async function toggleFullscreen() {
    if (!document.fullscreenEnabled) {
      return;
    }

    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }

      await document.documentElement.requestFullscreen();
    } catch {
      setFullscreen(Boolean(document.fullscreenElement));
    }
  }

  if (compact) {
    return (
      <IconButton
        className="fullscreen-button fullscreen-button--compact"
        type="button"
        aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
        aria-pressed={isFullscreen}
        disabled={!document.fullscreenEnabled}
        tooltip={isFullscreen ? "Exit fullscreen (F)" : "Enter fullscreen (F)"}
        data-shortcut="F"
        variant="ghost"
        onClick={toggleFullscreen}
      >
        {isFullscreen ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}
      </IconButton>
    );
  }

  return (
    <button
      className="fullscreen-button"
      type="button"
      aria-pressed={isFullscreen}
      disabled={!document.fullscreenEnabled}
      onClick={toggleFullscreen}
    >
      {isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
    </button>
  );
}
