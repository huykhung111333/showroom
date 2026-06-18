import { useEffect } from "react";
import { isValidEnvironmentId } from "../config/environmentConfig";
import { useShowroomStore } from "../stores/showroomStore";

export function useProductShareUrl({ enabled = true } = {}) {
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    return useShowroomStore.subscribe((state, previousState) => {
      if (
        state.selectedProductId === previousState.selectedProductId &&
        state.selectedColorId === previousState.selectedColorId &&
        state.selectedMaterialId === previousState.selectedMaterialId &&
        state.selectedEnvironmentId === previousState.selectedEnvironmentId
      ) {
        return;
      }

      writeProductSelectionToUrl({
        productId: state.selectedProductId,
        colorId: state.selectedColorId,
        materialId: state.selectedMaterialId,
        environmentId: state.selectedEnvironmentId,
      });
    });
  }, [enabled]);
}

export function initializeProductShareUrl(
  search = window.location.search,
  defaultEnvironmentId = null,
) {
  const initialSelection = readProductSelectionFromUrl(search, defaultEnvironmentId);

  useShowroomStore.setState({
    selectedColorId: initialSelection.colorId,
    selectedMaterialId: initialSelection.materialId,
    selectedEnvironmentId: initialSelection.environmentId,
  });
  writeProductSelectionToUrl({
    ...initialSelection,
    productId: useShowroomStore.getState().selectedProductId,
  });
}

function readProductSelectionFromUrl(search, defaultEnvironmentId) {
  const config = useShowroomStore.getState().showroomConfig;
  const params = new URLSearchParams(search);
  const colorId = params.get("color");
  const materialId = params.get("material");
  const environmentId = params.get("environment");

  return {
    colorId: config.colors.some((variant) => variant.id === colorId)
      ? colorId
      : config.defaultColorId,
    materialId: config.materials.some((variant) => variant.id === materialId)
      ? materialId
      : config.defaultMaterialId,
    environmentId: isValidEnvironmentId(environmentId)
      ? environmentId
      : defaultEnvironmentId,
  };
}

function writeProductSelectionToUrl({
  productId,
  colorId,
  materialId,
  environmentId,
}) {
  const url = new URL(window.location.href);

  if (productId) {
    url.pathname = `/showroom/${encodeURIComponent(productId)}`;
  }
  url.searchParams.delete("product");
  setSearchParam(url, "color", colorId);
  setSearchParam(url, "material", materialId);
  setSearchParam(url, "environment", environmentId);
  window.history.replaceState(null, "", url);
}

function setSearchParam(url, name, value) {
  if (value) {
    url.searchParams.set(name, value);
  } else {
    url.searchParams.delete(name);
  }
}
