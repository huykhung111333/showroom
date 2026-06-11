import { useEffect, useState } from "react";

const SAMPLE_INTERVAL_MS = 500;

export function FpsCounter() {
  const [fps, setFps] = useState(0);

  useEffect(() => {
    let animationFrameId;
    let frameCount = 0;
    let sampleStartedAt = performance.now();

    function measureFrame(timestamp) {
      frameCount += 1;

      const elapsed = timestamp - sampleStartedAt;

      if (elapsed >= SAMPLE_INTERVAL_MS) {
        setFps(Math.round((frameCount * 1000) / elapsed));
        frameCount = 0;
        sampleStartedAt = timestamp;
      }

      animationFrameId = requestAnimationFrame(measureFrame);
    }

    animationFrameId = requestAnimationFrame(measureFrame);

    return () => cancelAnimationFrame(animationFrameId);
  }, []);

  return (
    <output className="fps-counter" aria-label={`Performance: ${fps} FPS`}>
      {fps} FPS
    </output>
  );
}
