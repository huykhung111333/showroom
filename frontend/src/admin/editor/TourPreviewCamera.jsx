import { useEffect, useRef } from "react";
import { useThree, useFrame } from "@react-three/fiber";
import { Vector3 } from "three";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

const LERP_SPEED = 3.5;

export function TourPreviewCamera() {
  const { camera, controls } = useThree();
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const selectedId = useProductEditorStore((s) => s.selectedTourStepLocalId);
  const steps = useProductEditorStore((s) => s.draftConfig.tour?.steps ?? []);

  const targetPosRef = useRef(null);
  const targetLookRef = useRef(null);
  const animatingRef = useRef(false);

  useEffect(() => {
    if (editorMode !== "tour" || !selectedId) {
      animatingRef.current = false;
      targetPosRef.current = null;
      return;
    }
    const step = steps.find((s) => s.localId === selectedId);
    if (!step?.cameraPosition) return;
    targetPosRef.current = new Vector3(...step.cameraPosition);
    targetLookRef.current = step.cameraTarget ? new Vector3(...step.cameraTarget) : new Vector3(0, 0, 0);
    animatingRef.current = true;
  }, [editorMode, selectedId, steps]);

  useFrame((_, delta) => {
    if (!animatingRef.current || !targetPosRef.current) return;
    camera.position.lerp(targetPosRef.current, Math.min(1, LERP_SPEED * delta));
    if (targetLookRef.current) {
      if (controls?.target) {
        controls.target.lerp(targetLookRef.current, Math.min(1, LERP_SPEED * delta));
        controls.update?.();
      } else {
        camera.lookAt(targetLookRef.current);
      }
    }

    const dist = camera.position.distanceTo(targetPosRef.current);
    if (dist < 0.005) {
      camera.position.copy(targetPosRef.current);
      if (targetLookRef.current) {
        controls?.target?.copy(targetLookRef.current);
        controls?.update?.();
      }
      animatingRef.current = false;
    }
  });

  return null;
}
