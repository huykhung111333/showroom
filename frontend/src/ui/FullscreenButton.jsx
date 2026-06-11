import { useEffect } from "react";
import { useShowroomStore } from "../stores/showroomStore";

export function FullscreenButton() {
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
