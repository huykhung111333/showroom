import { Html } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Raycaster } from "three";
import {
  classifyCeilingPlacementClick,
  projectRayToCeilingPlacement,
} from "../../showroom-v2/ceilingLightPlacement.js";
import { CEILING_LIGHT_TYPES } from "../../showroom-v2/ceilingLights.js";

export function CeilingLightPlacementToolbar({
  active,
  count,
  lightType,
  max,
  onDone,
  onLightTypeChange,
  onSnapEnabledChange,
  onSnapStepChange,
  snapEnabled,
  snapStep,
}) {
  const { t } = useTranslation("showroomEditor");
  if (!active) return null;

  return (
    <section className="v2-light-placement-toolbar" aria-label={t("lighting.placementToolbar")}>
      <div className="v2-light-placement-toolbar__types" role="group" aria-label={t("lighting.type")}>
        {[CEILING_LIGHT_TYPES.PANEL, CEILING_LIGHT_TYPES.SPOT].map((type) => (
          <button
            key={type}
            type="button"
            className={`v2-light-placement-toolbar__type${lightType === type ? " is-active" : ""}`}
            aria-pressed={lightType === type}
            onClick={() => onLightTypeChange(type)}
          >
            {t(`lighting.${type}`)}
          </button>
        ))}
      </div>
      <label className="v2-light-placement-toolbar__snap">
        <input
          type="checkbox"
          checked={snapEnabled}
          onChange={(event) => onSnapEnabledChange(event.target.checked)}
        />
        {t("lighting.snap")}
      </label>
      <label className="v2-light-placement-toolbar__step">
        <span>{t("lighting.snapStep")}</span>
        <select
          value={snapStep}
          disabled={!snapEnabled}
          onChange={(event) => onSnapStepChange(Number(event.target.value))}
        >
          {[0.25, 0.5, 1].map((step) => (
            <option key={step} value={step}>{step} m</option>
          ))}
        </select>
      </label>
      <span className="v2-light-placement-toolbar__count">{count}/{max}</span>
      <button type="button" className="v2-light-placement-toolbar__done" onClick={onDone}>
        {t("lighting.done")}
      </button>
      <p className="v2-light-placement-toolbar__hint">{t("lighting.placementInstruction")}</p>
    </section>
  );
}

export function CeilingLightPlacementController({
  active,
  cameraGestureActive,
  existingLights,
  lightType,
  onInvalid,
  onPlace,
  roomConfig,
  snapEnabled,
  snapStep,
  spaceType,
}) {
  const { camera, gl, invalidate } = useThree();
  const [preview, setPreview] = useState(null);
  const pointerStartRef = useRef(null);
  const stateRef = useRef(null);
  const raycasterRef = useRef(new Raycaster());

  useEffect(() => {
    stateRef.current = {
      active,
      cameraGestureActive,
      existingLights,
      lightType,
      onInvalid,
      onPlace,
      roomConfig,
      snapEnabled,
      snapStep,
      spaceType,
    };
  }, [
    active,
    cameraGestureActive,
    existingLights,
    lightType,
    onInvalid,
    onPlace,
    roomConfig,
    snapEnabled,
    snapStep,
    spaceType,
  ]);

  useEffect(() => {
    const dom = gl.domElement;

    function projectPointer(event) {
      const rect = dom.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const ndc = {
        x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
        y: -((event.clientY - rect.top) / rect.height) * 2 + 1,
      };
      const raycaster = raycasterRef.current;
      raycaster.setFromCamera(ndc, camera);
      const current = stateRef.current;
      return projectRayToCeilingPlacement({
        origin: raycaster.ray.origin.toArray(),
        direction: raycaster.ray.direction.toArray(),
        roomConfig: current.roomConfig,
        spaceType: current.spaceType,
        snapEnabled: current.snapEnabled,
        snapStep: current.snapStep,
        existingLights: current.existingLights,
      });
    }

    function updatePreview(event) {
      if (!stateRef.current?.active) return null;
      const next = projectPointer(event);
      setPreview(next);
      invalidate();
      return next;
    }

    function onPointerMove(event) {
      updatePreview(event);
    }

    function onPointerDown(event) {
      const current = stateRef.current;
      if (!current) return;
      if (!current.active || event.button !== 0) return;
      pointerStartRef.current = {
        pointerId: event.pointerId,
        button: event.button,
        start: [event.clientX, event.clientY],
        altKey: event.altKey,
        spaceKey: Boolean(current.cameraGestureActive),
        cameraGesture: Boolean(current.cameraGestureActive),
      };
      dom.setPointerCapture?.(event.pointerId);
      updatePreview(event);
    }

    function onPointerUp(event) {
      const start = pointerStartRef.current;
      pointerStartRef.current = null;
      if (!start || start.pointerId !== event.pointerId) return;
      dom.releasePointerCapture?.(event.pointerId);
      const current = stateRef.current;
      if (!current) return;
      const isClick = classifyCeilingPlacementClick({
        ...start,
        end: [event.clientX, event.clientY],
        cameraGesture: start.cameraGesture || current.cameraGestureActive,
      });
      if (!isClick || !current.active) return;

      const result = updatePreview(event);
      if (result?.valid && result.ceilingPoint) {
        const [x, y, z] = result.ceilingPoint;
        current.onPlace?.({ x, y, z });
      } else {
        current.onInvalid?.(result?.reason ?? "invalid_ray");
      }
    }

    function clearPointer(event) {
      if (event?.pointerId != null) dom.releasePointerCapture?.(event.pointerId);
      pointerStartRef.current = null;
    }

    function onPointerLeave() {
      if (pointerStartRef.current) return;
      setPreview(null);
      invalidate();
    }

    dom.addEventListener("pointermove", onPointerMove);
    dom.addEventListener("pointerdown", onPointerDown);
    dom.addEventListener("pointerup", onPointerUp);
    dom.addEventListener("pointercancel", clearPointer);
    dom.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("blur", clearPointer);
    return () => {
      dom.removeEventListener("pointermove", onPointerMove);
      dom.removeEventListener("pointerdown", onPointerDown);
      dom.removeEventListener("pointerup", onPointerUp);
      dom.removeEventListener("pointercancel", clearPointer);
      dom.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("blur", clearPointer);
      pointerStartRef.current = null;
    };
  }, [camera, gl, invalidate]);

  if (!active || !preview?.ceilingPoint) return null;
  return <CeilingLightPlacementGhost lightType={lightType} preview={preview} />;
}

function CeilingLightPlacementGhost({ lightType, preview }) {
  const valid = preview.valid;
  const color = valid ? "#22c55e" : "#ef4444";
  const [x, y, z] = preview.ceilingPoint;
  return (
    <group position={[x, y, z]} name="ceiling-light-placement-preview">
      <mesh renderOrder={1000}>
        {lightType === CEILING_LIGHT_TYPES.SPOT
          ? <cylinderGeometry args={[0.15, 0.24, 0.28, 16]} />
          : <boxGeometry args={[1.2, 0.06, 0.6]} />}
        <meshBasicMaterial color={color} transparent opacity={0.65} depthTest={false} />
      </mesh>
      <Html center position={[0, 0.35, 0]} className="v2-light-placement-html">
        <span className={`v2-light-placement-label${valid ? "" : " is-invalid"}`}>
          {valid ? `${x.toFixed(2)}, ${z.toFixed(2)}` : preview.reason}
        </span>
      </Html>
    </group>
  );
}
