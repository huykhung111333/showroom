import { useEffect, useState } from "react";

const MOVEMENT_KEYS = {
  KeyW: "forward",
  KeyS: "backward",
  KeyA: "left",
  KeyD: "right",
};

const INITIAL_MOVEMENT = {
  forward: false,
  backward: false,
  left: false,
  right: false,
};

export function useKeyboardMovement({ enabled = true } = {}) {
  const [movement, setMovement] = useState(INITIAL_MOVEMENT);

  useEffect(() => {
    if (!enabled) return;

    function updateMovement(event, isPressed) {
      const direction = MOVEMENT_KEYS[event.code];

      if (!direction) {
        return;
      }

      event.preventDefault();

      setMovement((currentMovement) => {
        if (currentMovement[direction] === isPressed) {
          return currentMovement;
        }

        return {
          ...currentMovement,
          [direction]: isPressed,
        };
      });
    }

    function handleKeyDown(event) {
      updateMovement(event, true);
    }

    function handleKeyUp(event) {
      updateMovement(event, false);
    }

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      // Reset stuck keys when the movement system is disabled
      setMovement(INITIAL_MOVEMENT);
    };
  }, [enabled]);

  return movement;
}
