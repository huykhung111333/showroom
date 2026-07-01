import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Vector3 } from "three";
import { CANVAS_TOOLS, isTypingTarget } from "../../showroom-v2/editorInteraction";

const WASD_KEYS = Object.freeze({ KeyW: [0, 1], KeyS: [0, -1], KeyA: [-1, 0], KeyD: [1, 0] });
const CAMERA_PAN_SPEED = 0.9;

export function EditorCameraController({
  activeTool,
  disabled = false,
  modifierState,
  onGestureChange,
  orbitRef,
}) {
  const { camera, gl, invalidate } = useThree();
  const heldKeys = useRef(new Set());
  const right = useRef(new Vector3());
  const screenUp = useRef(new Vector3());
  const offset = useRef(new Vector3());
  const stateRef = useRef({ activeTool, disabled, modifierState, onGestureChange });

  useEffect(() => {
    stateRef.current = { activeTool, disabled, modifierState, onGestureChange };
  }, [activeTool, disabled, modifierState, onGestureChange]);

  useEffect(() => {
    applyOrbitBindings(orbitRef.current, activeTool, disabled, modifierState);
    invalidate();
  }, [activeTool, disabled, invalidate, modifierState, orbitRef]);

  useEffect(() => {
    const dom = gl.domElement;
    const activeKeys = heldKeys.current;

    function updateOrbitBindings() {
      const { activeTool: tool, disabled: isDisabled, modifierState: modifiers } = stateRef.current;
      applyOrbitBindings(orbitRef.current, tool, isDisabled, modifiers);
    }

    function setModifierPatch(patch) {
      stateRef.current.onGestureChange?.((current) => ({ ...current, ...patch }));
      window.requestAnimationFrame(updateOrbitBindings);
      invalidate();
    }

    function onKeyDown(event) {
      if (isTypingTarget(event.target)) return;
      if (event.code === "Space") {
        event.preventDefault();
        setModifierPatch({ spaceKey: true });
      }
      if (event.key === "Alt") setModifierPatch({ altKey: true });
      if (event.code in WASD_KEYS) {
        const { activeTool: tool, modifierState: modifiers } = stateRef.current;
        if (tool === CANVAS_TOOLS.CAMERA || modifiers?.rightMouse) {
          event.preventDefault();
          activeKeys.add(event.code);
          invalidate();
        }
      }
    }

    function onKeyUp(event) {
      if (event.code === "Space") setModifierPatch({ spaceKey: false, dragging: false });
      if (event.key === "Alt") setModifierPatch({ altKey: false, dragging: false });
      if (event.code in WASD_KEYS) activeKeys.delete(event.code);
    }

    function onPointerDown(event) {
      if (event.button === 2) {
        event.preventDefault();
        setModifierPatch({ rightMouse: true, dragging: true });
      } else if (event.button === 1 || stateRef.current.modifierState?.spaceKey || stateRef.current.modifierState?.altKey || stateRef.current.activeTool === CANVAS_TOOLS.CAMERA) {
        setModifierPatch({ dragging: true });
      }
      updateOrbitBindings();
    }

    function onPointerUp() {
      setModifierPatch({ rightMouse: false, dragging: false });
      activeKeys.clear();
    }

    function onContextMenu(event) {
      event.preventDefault();
    }

    function onBlur() {
      activeKeys.clear();
      setModifierPatch({ altKey: false, spaceKey: false, rightMouse: false, dragging: false });
    }

    updateOrbitBindings();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    dom.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointerup", onPointerUp);
    dom.addEventListener("contextmenu", onContextMenu);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      dom.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      dom.removeEventListener("contextmenu", onContextMenu);
      activeKeys.clear();
    };
  }, [gl, invalidate, orbitRef]);

  useFrame((_, delta) => {
    const controls = orbitRef.current;
    const { activeTool: tool, disabled: isDisabled, modifierState: modifiers } = stateRef.current;
    const cameraKeysActive = tool === CANVAS_TOOLS.CAMERA || modifiers?.rightMouse;
    if (!controls || isDisabled || !cameraKeysActive || heldKeys.current.size === 0) return;

    let dx = 0;
    let dy = 0;
    for (const code of heldKeys.current) {
      const [kx, ky] = WASD_KEYS[code];
      dx += kx;
      dy += ky;
    }
    if (dx !== 0 || dy !== 0) {
      const distance = camera.position.distanceTo(controls.target) || 10;
      const speed = CAMERA_PAN_SPEED * distance * delta;
      right.current.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(dx * speed);
      screenUp.current.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(dy * speed);
      offset.current.copy(right.current).add(screenUp.current);
      controls.object.position.add(offset.current);
      controls.target.add(offset.current);
      controls.update();
      invalidate();
    }
  });

  return null;
}

function applyOrbitBindings(controls, activeTool, disabled, modifiers = {}) {
  if (!controls) return;
  const cameraTool = activeTool === CANVAS_TOOLS.CAMERA || modifiers?.rightMouse;
  controls.enabled = !disabled;
  controls.enableRotate = !disabled && (cameraTool || Boolean(modifiers?.altKey));
  controls.enablePan = !disabled && (cameraTool || Boolean(modifiers?.spaceKey));
  controls.enableZoom = !disabled;
  controls.mouseButtons = {
    LEFT: modifiers?.spaceKey ? 2 : cameraTool || modifiers?.altKey ? 0 : null,
    MIDDLE: 2,
    RIGHT: null,
  };
  controls.touches = {};
}
