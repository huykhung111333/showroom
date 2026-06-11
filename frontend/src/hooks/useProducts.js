import { useEffect, useState } from "react";
import { fetchProducts, isAbortError } from "../api/showroomApi";
import { FALLBACK_PRODUCT_CONFIG } from "../config/productConfig";

export function useProducts() {
  const [state, setState] = useState({
    products: [],
    error: null,
    loading: true,
  });

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    fetchProducts({ signal: controller.signal })
      .then((products) => {
        if (active) {
          setState({ products, error: null, loading: false });
        }
      })
      .catch((error) => {
        if (isAbortError(error)) {
          return;
        }

        console.warn("Falling back to local product list.", error);

        if (active) {
          const requestedProductId = new URLSearchParams(
            window.location.search,
          ).get("product");

          setState({
            products: [
              {
                id: requestedProductId ?? FALLBACK_PRODUCT_CONFIG.id,
                name: FALLBACK_PRODUCT_CONFIG.name,
                description: "Local fallback product",
              },
            ],
            error,
            loading: false,
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  return state;
}
