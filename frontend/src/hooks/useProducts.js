import { useEffect, useState } from "react";
import { fetchProducts, isAbortError } from "../api/showroomApi";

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

        if (active) {
          setState({
            products: [],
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
