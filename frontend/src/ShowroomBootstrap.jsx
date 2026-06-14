import { useEffect, useRef, useState } from "react";
import App from "./App";
import { isAbortError, loadEnvironments } from "./api/showroomApi";
import { useProducts } from "./hooks/useProducts";
import { useShowroomConfig } from "./hooks/useShowroomConfig";
import { initializeProductShareUrl } from "./hooks/useProductShareUrl";
import { initLoadTimingObserver } from "./monitoring";
import { isValidEnvironmentId } from "./config/environmentConfig";
import { buildRuntimeOverrideState } from "./showroom-v2/runtimeOverrides";
import { useShowroomStore } from "./stores/showroomStore";

const ENVIRONMENT_TIMEOUT_MS = 4000;

export function ShowroomBootstrap({ requestedProductId, initialOverrides, inModal = false }) {
  useEffect(() => {
    const observer = initLoadTimingObserver();
    return () => observer?.disconnect();
  }, []);

  const productsState = useProducts();
  const selectedProductId = useShowroomStore(
    (state) => state.selectedProductId,
  );
  const configState = useShowroomConfig(selectedProductId);
  const hasInitializedShowroom = useShowroomStore(
    (state) => state.hasInitializedShowroom,
  );
  const [environmentState, setEnvironmentState] = useState({
    error: null,
    loading: true,
  });
  const defaultEnvironmentIdRef = useRef(null);

  useEffect(() => {
    if (productsState.loading || productsState.products.length === 0) {
      return;
    }

    const selectedProduct =
      productsState.products.find(
        (product) => product.id === requestedProductId,
      ) ?? productsState.products[0];

    useShowroomStore
      .getState()
      .initializeProducts(productsState.products, selectedProduct.id);
  }, [productsState.loading, productsState.products, requestedProductId]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    loadEnvironments({
      signal: controller.signal,
      timeoutMs: ENVIRONMENT_TIMEOUT_MS,
    })
      .then((defaultEnvironmentId) => {
        if (active) {
          defaultEnvironmentIdRef.current = defaultEnvironmentId;
          setEnvironmentState({ error: null, loading: false });
        }
      })
      .catch((environmentError) => {
        if (isAbortError(environmentError)) {
          return;
        }

        if (active) {
          setEnvironmentState({ error: environmentError, loading: false });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (!configState.config || environmentState.loading) {
      return;
    }

    if (useShowroomStore.getState().showroomConfig === configState.config) {
      applyPlacementOverrides(configState.config);
      return;
    }

    if (!hasInitializedShowroom) {
      const initialSearch = window.location.search;

      useShowroomStore.getState().setShowroomConfig(configState.config, true);
      initializeProductShareUrl(initialSearch, defaultEnvironmentIdRef.current);
      useShowroomStore.getState().markShowroomInitialized();
      applyPlacementOverrides(configState.config);
      return;
    }

    useShowroomStore.getState().setShowroomConfig(configState.config);
    applyPlacementOverrides(configState.config);

    function applyPlacementOverrides(config) {
      if (initialOverrides === undefined) return;
      useShowroomStore.setState(
        buildRuntimeOverrideState(
          initialOverrides,
          config,
          defaultEnvironmentIdRef.current,
          isValidEnvironmentId,
        ),
      );
    }
  }, [configState.config, environmentState.loading, hasInitializedShowroom, initialOverrides]);

  const isInitialLoading =
    productsState.loading ||
    environmentState.loading ||
    !selectedProductId ||
    (!configState.config && !hasInitializedShowroom);

  if (!productsState.loading && productsState.error) {
    return (
      <div className="config-loading" role="alert">
        Product service is unavailable. The showroom cannot load without an R2-backed
        product.
      </div>
    );
  }

  if (!productsState.loading && productsState.products.length === 0) {
    return (
      <div className="config-loading" role="status">
        No published products are currently available.
      </div>
    );
  }

  if (isInitialLoading) {
    if (configState.error && selectedProductId) {
      return (
        <div className="config-loading" role="alert">
          This product configuration is unavailable. No local model fallback is used.
        </div>
      );
    }
    return (
      <div className="config-loading" role="status">
        Loading showroom configuration...
      </div>
    );
  }

  return (
    <>
      <App inModal={inModal} />
      {configState.loading && (
        <div className="config-loading product-config-loading" role="status">
          Loading selected product...
        </div>
      )}
      {(productsState.error || configState.error || environmentState.error) && (
        <div className="config-warning" role="alert">
          {productsState.error &&
            "Product list API unavailable. "}
          {configState.error &&
            "Product config incomplete or unavailable. "}
          {environmentState.error &&
            "Environment API unavailable. Neutral lighting is active."}
        </div>
      )}
    </>
  );
}
