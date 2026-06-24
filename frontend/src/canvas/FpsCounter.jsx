import { useEffect, useRef } from "react";

export function FpsCounter() {
  const counterRef = useRef(null);

  useEffect(() => {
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
  }, []);

  return (
    <div className="fps-counter" ref={counterRef} aria-label="FPS">
      -- FPS
    </div>
  );
}
