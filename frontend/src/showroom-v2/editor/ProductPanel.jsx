import { useEffect, useState } from "react";
import { Plus, Search } from "lucide-react";
import { loadAdminProducts } from "../../admin/adminApi";
import { AdminError } from "../../admin/AdminCommon";

export function ProductPanel({ adminApiKey, onAddProduct }) {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    loadAdminProducts(adminApiKey, { signal: controller.signal })
      .then((data) => { setProducts(data); setLoading(false); })
      .catch((err) => { if (err.name !== "AbortError") { setError(err); setLoading(false); } });
    return () => controller.abort();
  }, [adminApiKey]);

  const filtered = products.filter(
    (p) =>
      p.status === "PUBLISHED" &&
      p.name.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <div className="v2-panel">
      <div className="v2-panel-header">
        <h3>Products</h3>
        <p className="admin-muted">Click to place in scene</p>
      </div>

      <div className="v2-panel-search">
        <Search size={14} />
        <input
          type="text"
          placeholder="Search products…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {loading && <p className="admin-muted v2-panel-msg">Loading…</p>}
      {error && <AdminError error={error} />}

      {!loading && !error && (
        <ul className="v2-product-list">
          {filtered.length === 0 && (
            <li className="admin-muted v2-panel-msg">No published products found.</li>
          )}
          {filtered.map((product) => (
            <li key={product.id}>
              <button
                type="button"
                className="v2-product-item"
                onClick={() => onAddProduct(product)}
                title={`Add "${product.name}" to scene`}
              >
                <Plus size={14} />
                <span>{product.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
