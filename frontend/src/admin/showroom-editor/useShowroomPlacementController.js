import { useCallback, useEffect, useMemo, useState } from "react";
import { Vector3 } from "three";
import { clampSpawnToMovementBounds } from "../../showroom-v2/roomGeometry";
import { recordShowroomEditorEvent } from "../../monitoring";
import { computeObjectBox } from "./canvasGeometryUtils";
import { alignPlacementPatches, distributePlacementPatches } from "./batchLayout";
import { roundTransform } from "../showroomEditorHelpers";
import { snapPlacementTransformPatch } from "./transformSnap";
import { loadAdminProductsPage } from "../adminApi";
import { resolvePlacementAtView } from "./placementAtView";

/** Placement mutations and linked-product lookup; persisted changes still go through the editor store. */
export function useShowroomPlacementController({
  adminApiKey,
  addPlacement,
  boundsByPlacementId,
  config,
  objectRefs,
  orbitRef,
  selectedModel,
  selectedObject,
  selectedPlacement,
  selectedPlacementIds,
  setProductCreateContext,
  setSaveError,
  spawnPoint,
  spawnRef,
  t,
  transformSnap,
  transformSnapBypassed,
  updatePlacement,
  updatePlacements,
  updateRoomConfig,
  waypointMovementBounds,
  placements,
}) {
  const [linkedProducts, setLinkedProducts] = useState([]);
  const [linkedProductsAssetId, setLinkedProductsAssetId] = useState(null);
  const [productsLoading, setProductsLoading] = useState(false);

  useEffect(() => {
    if (!selectedPlacement?.assetId) return undefined;
    const controller = new AbortController();
    loadAdminProductsPage(adminApiKey, { status: "PUBLISHED", assetId: selectedPlacement.assetId, signal: controller.signal })
      .then((page) => {
        setLinkedProducts(page.data);
        setLinkedProductsAssetId(selectedPlacement.assetId);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setLinkedProducts([]);
        setLinkedProductsAssetId(selectedPlacement.assetId);
      });
    return () => controller.abort();
  }, [adminApiKey, selectedPlacement?.assetId]);

  const setTransformFromObject = useCallback(() => {
    if (!selectedPlacement || selectedPlacement.editorLocked) return;
    const object = objectRefs.current.get(selectedPlacement.id);
    if (!object) return;
    updatePlacement(selectedPlacement.id, snapPlacementTransformPatch({
      position: object.position.toArray(),
      rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
      scale: object.scale.toArray(),
    }, transformSnap, { bypass: transformSnapBypassed }), "transform_placement");
  }, [objectRefs, selectedPlacement, transformSnap, transformSnapBypassed, updatePlacement]);

  const addAssetAtView = useCallback((asset) => {
    const camera = orbitRef.current?.object;
    const direction = new Vector3(0, -0.35, -1);
    camera?.getWorldDirection?.(direction);
    const position = resolvePlacementAtView({
      cameraPosition: camera?.position?.toArray?.(),
      cameraDirection: direction.toArray(),
      cameraTarget: orbitRef.current?.target?.toArray?.(),
      movementBounds: waypointMovementBounds,
      placements,
      boundsByPlacementId,
    });
    addPlacement(asset, { position });
    if (placements.length === 0) {
      recordShowroomEditorEvent("showroom_editor.first_asset_placed", { source: "asset_library", result: "succeeded" });
    }
  }, [addPlacement, boundsByPlacementId, orbitRef, placements, waypointMovementBounds]);

  const setSpawnFromObject = useCallback(() => {
    const object = spawnRef.current;
    if (!object) return;
    const nextSpawn = clampSpawnToMovementBounds({
      ...spawnPoint,
      position: [roundTransform(object.position.x), 0, roundTransform(object.position.z)],
    }, config.spaceType, config.roomConfig, true);
    object.position.set(nextSpawn.position[0], 0, nextSpawn.position[2]);
    updateRoomConfig({ spawnPoint: nextSpawn }, "move_spawn_point");
  }, [config.roomConfig, config.spaceType, spawnPoint, spawnRef, updateRoomConfig]);

  const placeSelectedOnFloor = useCallback(() => {
    if (!selectedPlacement || selectedPlacement.editorLocked || !selectedObject || !selectedModel) return;
    const box = computeObjectBox(selectedModel);
    if (!box) return;
    updatePlacement(selectedPlacement.id, {
      position: [selectedObject.position.x, roundTransform(selectedObject.position.y - box.min.y), selectedObject.position.z],
    }, "place_placement_on_floor");
  }, [selectedModel, selectedObject, selectedPlacement, updatePlacement]);

  const refreshLinkedProducts = useCallback(async () => {
    if (!selectedPlacement?.assetId) return;
    setProductsLoading(true);
    try {
      const page = await loadAdminProductsPage(adminApiKey, { status: "PUBLISHED", assetId: selectedPlacement.assetId });
      setLinkedProducts(page.data);
      setLinkedProductsAssetId(selectedPlacement.assetId);
    } catch (error) {
      setSaveError(error);
    } finally {
      setProductsLoading(false);
    }
  }, [adminApiKey, selectedPlacement, setSaveError]);

  const openProductCreateDialog = useCallback(() => {
    if (!selectedPlacement?.assetId) return;
    const suggestedName = selectedPlacement.instanceLabel || selectedPlacement.asset?.metadata?.name || t("createProduct.newProductDefaultName");
    setProductCreateContext({ assetId: selectedPlacement.assetId, initialName: suggestedName });
  }, [selectedPlacement, setProductCreateContext, t]);

  const handleToggleLock = useCallback((id, editorLocked) => {
    updatePlacement(id, { editorLocked }, editorLocked ? "lock_placement" : "unlock_placement");
  }, [updatePlacement]);

  const handleToggleVisible = useCallback((id, visible) => {
    updatePlacement(id, { visible }, "toggle_placement");
  }, [updatePlacement]);

  const handlePlacementPatch = useCallback((patch) => {
    if (!selectedPlacement) return;
    updatePlacement(selectedPlacement.id, snapPlacementTransformPatch(patch, transformSnap, { bypass: transformSnapBypassed }));
  }, [selectedPlacement, transformSnap, transformSnapBypassed, updatePlacement]);

  const selectedPlacements = useMemo(
    () => placements.filter((placement) => selectedPlacementIds.includes(placement.id)),
    [placements, selectedPlacementIds],
  );
  const applyBatchLayout = useCallback((operation, axis, edge = "center") => {
    const patches = operation === "distribute"
      ? distributePlacementPatches(selectedPlacements, boundsByPlacementId, axis)
      : alignPlacementPatches(selectedPlacements, boundsByPlacementId, axis, edge);
    updatePlacements(patches, `${operation}_placements_${axis}_${edge}`);
  }, [boundsByPlacementId, selectedPlacements, updatePlacements]);

  const handleUnlockPlacement = useCallback(() => {
    if (selectedPlacement) updatePlacement(selectedPlacement.id, { editorLocked: false }, "unlock_placement");
  }, [selectedPlacement, updatePlacement]);

  return {
    applyBatchLayout,
    addAssetAtView,
    handlePlacementPatch,
    handleToggleLock,
    handleToggleVisible,
    handleUnlockPlacement,
    linkedProducts,
    linkedProductsAssetId,
    openProductCreateDialog,
    placeSelectedOnFloor,
    productsLoading,
    refreshLinkedProducts,
    setSpawnFromObject,
    setTransformFromObject,
  };
}
