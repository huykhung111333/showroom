import { useShowroomStore } from "../stores/showroomStore";

export function ProductSelector() {
  const products = useShowroomStore((state) => state.products);
  const selectedProductId = useShowroomStore(
    (state) => state.selectedProductId,
  );
  const isLoading = useShowroomStore((state) => state.isProductConfigLoading);
  const setSelectedProduct = useShowroomStore(
    (state) => state.setSelectedProduct,
  );

  return (
    <label className="product-selector">
      <span>Product</span>
      <select
        aria-label="Product"
        value={selectedProductId ?? ""}
        disabled={isLoading || products.length === 0}
        onChange={(event) => setSelectedProduct(event.target.value)}
      >
        {products.map((product) => (
          <option key={product.id} value={product.id}>
            {product.name}
          </option>
        ))}
      </select>
    </label>
  );
}
