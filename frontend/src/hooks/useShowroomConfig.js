import { useEffect, useState } from "react";
import { fetchProductConfig, isAbortError } from "../api/showroomApi";
import { FALLBACK_HOTSPOTS } from "../config/hotspots";
import { FALLBACK_PRODUCT_CONFIG } from "../config/productConfig";
import { FALLBACK_TOUR_STEPS } from "../config/tourSteps";

export function useShowroomConfig(productId) {
  const [state, setState] = useState({
    config: null,
    error: null,
    isFallback: false,
    loading: true,
    productId,
  });

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    if (!productId) {
      return () => {
        active = false;
        controller.abort();
      };
    }

    fetchProductConfig(productId, { signal: controller.signal })
      .then((product) => {
        if (active) {
          setState({
            config: product,
            error: null,
            isFallback: false,
            loading: false,
            productId,
          });
        }
      })
      .catch((error) => {
        if (isAbortError(error)) {
          return;
        }

        console.warn("Falling back to local product config bundle.", error);

        if (active) {
          setState({
            config: createFallbackConfig(productId),
            error,
            isFallback: true,
            loading: false,
            productId,
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [productId]);

  if (state.productId !== productId) {
    return {
      config: null,
      error: null,
      isFallback: false,
      loading: true,
    };
  }

  return state;
}

function createFallbackConfig(productId) {
  // Fallback config is intentionally a complete local bundle.
  // We never merge partial API data with these records, because that can create
  // cross-references like API tour steps pointing at fallback hotspots.
  return {
    id: productId ?? FALLBACK_PRODUCT_CONFIG.id,
    name: FALLBACK_PRODUCT_CONFIG.name,
    description: null,
    modelUrl: FALLBACK_PRODUCT_CONFIG.modelPath,
    defaultColorId: FALLBACK_PRODUCT_CONFIG.defaultColorId,
    defaultMaterialId: FALLBACK_PRODUCT_CONFIG.defaultMaterialId,
    colors: FALLBACK_PRODUCT_CONFIG.colors.map((color) => ({ ...color })),
    materials: FALLBACK_PRODUCT_CONFIG.materials.map((material) => ({
      ...material,
    })),
    hotspots: FALLBACK_HOTSPOTS.map((hotspot) => ({ ...hotspot })),
    tourSteps: FALLBACK_TOUR_STEPS.map((step, index) => ({
      ...step,
      order: index,
    })),
  };
}
