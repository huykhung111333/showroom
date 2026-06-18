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
  const hasSetModalModeRef = useRef(false);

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
    useShowroomStore.getState().setUiContext({ inModal });
    return () => {
      useShowroomStore.getState().setUiContext({ inModal: false });
    };
  }, [inModal]);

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

      useShowroomStore.getState().setShowroomConfig(configState.config, !inModal);
      if (inModal) {
        useShowroomStore.setState({
          selectedEnvironmentId: defaultEnvironmentIdRef.current,
        });
      } else {
        initializeProductShareUrl(initialSearch, defaultEnvironmentIdRef.current);
      }
      useShowroomStore.getState().markShowroomInitialized();
      applyPlacementOverrides(configState.config);

      if (inModal && !hasSetModalModeRef.current) {
        hasSetModalModeRef.current = true;
        useShowroomStore.getState().setCameraMode("studio");
      }
      return;
    }

    useShowroomStore.getState().setShowroomConfig(configState.config);
    applyPlacementOverrides(configState.config);

    if (inModal && !hasSetModalModeRef.current) {
      hasSetModalModeRef.current = true;
      useShowroomStore.getState().setCameraMode("studio");
    }

    function applyPlacementOverrides(config) {
      if (initialOverrides == null) return; // null means "no overrides" — skip to avoid resetting isIntroActive
      useShowroomStore.setState(
        buildRuntimeOverrideState(
          initialOverrides,
          config,
          defaultEnvironmentIdRef.current,
          isValidEnvironmentId,
        ),
      );
    }
  }, [configState.config, environmentState.loading, hasInitializedShowroom, initialOverrides, inModal]);

  const isInitialLoading =
    productsState.loading ||
    environmentState.loading ||
    !selectedProductId ||
    (!configState.config && !hasInitializedShowroom);
  const configLoadingClass = `config-loading${inModal ? " config-loading--modal" : ""}`;
  const productConfigLoadingClass = `config-loading product-config-loading${inModal ? " config-loading--modal product-config-loading--modal" : ""}`;
  const configWarningClass = `config-warning${inModal ? " config-warning--modal" : ""}`;

  if (!productsState.loading && productsState.error) {
    return (
      <div className={configLoadingClass} role="alert">
        Product service is unavailable. The showroom cannot load without an R2-backed
        product.
      </div>
    );
  }

  if (!productsState.loading && productsState.products.length === 0) {
    return (
      <div className={configLoadingClass} role="status">
        No published products are currently available.
      </div>
    );
  }

  if (isInitialLoading) {
    if (configState.error && selectedProductId) {
      return (
        <div className={configLoadingClass} role="alert">
          This product configuration is unavailable. No local model fallback is used.
        </div>
      );
    }
    return (
      <div className={configLoadingClass} role="status">
        Loading showroom configuration...
      </div>
    );
  }

  return (
    <>
      <App inModal={inModal} />
      {configState.loading && (
        <div className={productConfigLoadingClass} role="status">
          Loading selected product...
        </div>
      )}
      {(productsState.error || configState.error || environmentState.error) && (
        <div className={configWarningClass} role="alert">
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
