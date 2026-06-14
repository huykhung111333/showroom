import { useEffect, useState } from "react";
import { fetchProductConfig, isAbortError } from "../api/showroomApi";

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

        if (active) {
          setState({
            config: null,
            error,
            isFallback: false,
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
