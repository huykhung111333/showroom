import { useProgress } from "@react-three/drei";
import { useEffect, useState } from "react";

const HIDE_DELAY_MS = 300;

export function ShowroomLoadingOverlay({ compact = false }) {
  const { active, item, loaded, progress, total } = useProgress();
  const [hasCompletedInitialLoad, setHasCompletedInitialLoad] = useState(false);

  useEffect(() => {
    if (active || progress < 100 || hasCompletedInitialLoad) {
      return undefined;
    }

    const timeoutId = window.setTimeout(() => {
      setHasCompletedInitialLoad(true);
    }, HIDE_DELAY_MS);

    return () => window.clearTimeout(timeoutId);
  }, [active, hasCompletedInitialLoad, progress]);

  if (!active && hasCompletedInitialLoad) {
    return null;
  }

  const displayProgress = active || progress > 0 ? progress : 0;
  const roundedProgress = Math.round(displayProgress);

  if (compact) {
    return (
      <div
        className="showroom-loading-overlay showroom-loading-overlay--compact"
        role="status"
        aria-live="polite"
        aria-label={`Loading ${roundedProgress}%`}
      >
        <div
          className="showroom-loading-bar-compact"
          style={{ transform: `scaleX(${displayProgress / 100})` }}
        />
      </div>
    );
  }

  return (
    <div
      className={`showroom-loading-overlay${active ? " is-loading" : ""}`}
      role="status"
      aria-live="polite"
      aria-label={`Loading showroom ${roundedProgress}%`}
    >
      <div className="showroom-loading-content">
        <div className="showroom-loading-title">Loading Showroom...</div>
        <div className="showroom-loading-percent">{roundedProgress}%</div>
        <div
          className="showroom-loading-track"
          role="progressbar"
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow={roundedProgress}
        >
          <div
            className="showroom-loading-bar"
            style={{ transform: `scaleX(${displayProgress / 100})` }}
          />
        </div>
        <div className="showroom-loading-detail">
          {active && total > 0
            ? `${loaded} of ${total} assets`
            : "Preparing 3D showroom"}
          {active && item ? (
            <span className="showroom-loading-item">{getAssetName(item)}</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function getAssetName(item) {
  const pathWithoutQuery = item.split("?")[0];
  return pathWithoutQuery.split("/").pop() || "asset";
}
