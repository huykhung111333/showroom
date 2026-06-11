import { Html, useProgress } from "@react-three/drei";

export function LoadingScreen() {
  const { progress } = useProgress();
  const roundedProgress = Math.round(progress);

  return (
    <Html center>
      <div className="loading-screen">
        <div className="loading-title">Loading Showroom...</div>
        <div className="loading-percent">{roundedProgress}%</div>
        <div className="loading-track">
          <div
            className="loading-bar"
            style={{ transform: `scaleX(${Math.max(progress, 2) / 100})` }}
          />
        </div>
      </div>
    </Html>
  );
}
