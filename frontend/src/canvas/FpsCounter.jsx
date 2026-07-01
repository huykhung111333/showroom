import { useEffect, useRef } from "react";

export function FpsCounter({ fps = null }) {
  const counterRef = useRef(null);

  useEffect(() => {
    if (fps == null || !counterRef.current) return;
    counterRef.current.textContent = `${Math.round(fps)} FPS`;
  }, [fps]);

  useEffect(() => {
    if (fps != null) return undefined;
    let frame = 0;
    let animationFrameId = 0;
    let lastSampleAt = performance.now();

    function tick(now) {
      frame += 1;
      const elapsed = now - lastSampleAt;

      if (elapsed >= 500) {
        if (counterRef.current) {
          counterRef.current.textContent = `${Math.round((frame * 1000) / elapsed)} FPS`;
        }
        frame = 0;
        lastSampleAt = now;
      }

      animationFrameId = requestAnimationFrame(tick);
    }

    animationFrameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animationFrameId);
  }, [fps]);

  return (
    <div className="fps-counter" ref={counterRef} aria-label="FPS">
      -- FPS
    </div>
  );
}
