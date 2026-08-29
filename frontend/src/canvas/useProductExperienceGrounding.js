import { useLayoutEffect, useMemo, useState } from "react";
import { Box3, Raycaster } from "three";
import { normalizeProductExperienceTransform, resolveGroundedProductPosition } from "./productExperienceTransform";
import { findHighestRoomSupportY } from "./roomCollisionRaycast";

// The product group is already normalized so its local minimum Y is zero.
// We still measure its final world bounds because authored rotation and scale
// change the actual support footprint.
export function useProductExperienceGrounding({ productGroupRef, productTransform, roomRoot }) {
  const transform = useMemo(() => normalizeProductExperienceTransform(productTransform), [productTransform]);
  const [positionX, positionY, positionZ] = transform.position;
  const [rotationX, rotationY, rotationZ] = transform.rotation;
  const [scaleX, scaleY, scaleZ] = transform.scale;
  const [grounding, setGrounding] = useState(null);

  useLayoutEffect(() => {
    if (transform.groundingMode !== "auto" || !roomRoot || !productGroupRef.current) {
      setGrounding(null);
      return;
    }
    const product = productGroupRef.current;
    product.updateWorldMatrix(true, true);
    const bounds = new Box3().setFromObject(product);
    if (bounds.isEmpty()) return;
    // Remove the rendered group position (which may include the previous
    // grounding correction) to recover the product's geometry-only minimum.
    const baseMinY = bounds.min.y - product.position.y;
    const supportY = findHighestRoomSupportY({
      minY: bounds.min.y,
      points: supportFootprint(bounds),
      raycaster: new Raycaster(),
      roomRoot,
    });
    if (!Number.isFinite(supportY)) {
      setGrounding(null);
      return;
    }
    setGrounding((current) => (
      current?.roomRoot === roomRoot
      && Math.abs(current.baseMinY - baseMinY) < 0.00001
      && Math.abs(current.supportY - supportY) < 0.00001
        ? current
        : { baseMinY, roomRoot, supportY }
    ));
  }, [
    productGroupRef,
    roomRoot,
    transform.groundingMode,
    positionX,
    positionY,
    positionZ,
    rotationX,
    rotationY,
    rotationZ,
    scaleX,
    scaleY,
    scaleZ,
  ]);

  const position = useMemo(() => resolveGroundedProductPosition({
    baseMinY: grounding?.roomRoot === roomRoot ? grounding.baseMinY : null,
    supportY: grounding?.roomRoot === roomRoot ? grounding.supportY : null,
    transform,
  }), [grounding, roomRoot, transform]);
  return {
    groundingOffsetY: Number((position[1] - transform.position[1]).toFixed(6)),
    position,
    transform,
  };
}

function supportFootprint(bounds) {
  const xInset = (bounds.max.x - bounds.min.x) * 0.2;
  const zInset = (bounds.max.z - bounds.min.z) * 0.2;
  const minX = bounds.min.x + xInset;
  const maxX = bounds.max.x - xInset;
  const minZ = bounds.min.z + zInset;
  const maxZ = bounds.max.z - zInset;
  return [
    [(minX + maxX) / 2, (minZ + maxZ) / 2],
    [minX, minZ],
    [minX, maxZ],
    [maxX, minZ],
    [maxX, maxZ],
  ];
}
