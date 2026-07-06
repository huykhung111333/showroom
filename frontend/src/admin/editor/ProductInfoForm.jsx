import { useProductEditorStore } from "../../stores/useProductEditorStore";

const DIACRITIC_RE = new RegExp("[\\u0300-\\u036f]", "g");

function toSlug(name) {
  return name
    .toLowerCase()
    .trim()
    .normalize("NFD")
    .replace(DIACRITIC_RE, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function ProductInfoForm() {
  const draftConfig = useProductEditorStore((s) => s.draftConfig);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);

  const productInfo = draftConfig.productInfo ?? {};
  const specs = Array.isArray(productInfo.specs) ? productInfo.specs : [];

  function updateInfo(patch) {
    updateConfig({ productInfo: { ...productInfo, ...patch } });
  }

  function updateSpec(index, field, value) {
    const updated = specs.map((s, i) => i === index ? { ...s, [field]: value } : s);
    updateInfo({ specs: updated });
  }

  function addSpec() {
    updateInfo({ specs: [...specs, { label: "", value: "" }] });
  }

  function removeSpec(index) {
    updateInfo({ specs: specs.filter((_, i) => i !== index) });
  }

  function handleGenerateSlug() {
    const name = draftConfig.name ?? "";
    const slug = toSlug(name);
    if (slug) updateConfig({ slug });
  }

  const slugValue = draftConfig.slug ?? "";
  const slugFormatError = slugValue && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slugValue)
    ? "Lowercase letters, numbers, and hyphens only (e.g. my-product)"
    : null;

  return (
    <div className="pe-panel pe-panel--info">
      <h3 className="pe-panel-title">Product Info</h3>

      <label className="pe-label">
        <span>Name</span>
        <input
          value={draftConfig.name ?? ""}
          onChange={(e) => updateConfig({ name: e.target.value })}
          placeholder="Product name"
          aria-label="Product name"
        />
      </label>

      <div className="pe-label">
        <div className="pe-slug-header">
          <span>Slug</span>
          <button type="button" className="pe-btn pe-btn--link" onClick={handleGenerateSlug}>
            ↺ from name
          </button>
        </div>
        <input
          className="pe-input pe-slug-input"
          value={slugValue}
          onChange={(e) => updateConfig({ slug: e.target.value })}
          placeholder="my-product-name"
          aria-label="Product slug"
          spellCheck={false}
        />
        {slugFormatError
          ? <span className="pe-slug-error" role="alert">{slugFormatError}</span>
          : <span className="pe-hint">Used in the public URL — lowercase, hyphens only</span>
        }
      </div>

      <label className="pe-label">
        <span>Tagline</span>
        <input
          value={productInfo.tagline ?? ""}
          onChange={(e) => updateInfo({ tagline: e.target.value })}
          placeholder="Short headline for the product"
        />
      </label>

      <label className="pe-label">
        <span>Description</span>
        <textarea
          rows={3}
          value={draftConfig.description ?? ""}
          onChange={(e) => updateConfig({ description: e.target.value })}
          placeholder="Short product description"
        />
      </label>

      <fieldset className="pe-fieldset">
        <legend className="pe-label-text">Call to Action</legend>
        <label className="pe-label">
          <span>Label</span>
          <input
            value={productInfo.cta?.label ?? ""}
            onChange={(e) => updateInfo({ cta: { ...productInfo.cta, label: e.target.value } })}
            placeholder="Buy Now"
          />
        </label>
        <label className="pe-label">
          <span>URL</span>
          <input
            type="url"
            value={productInfo.cta?.url ?? ""}
            onChange={(e) => updateInfo({ cta: { ...productInfo.cta, url: e.target.value } })}
            placeholder="https://example.com/product"
          />
        </label>
      </fieldset>

      <div className="pe-specs">
        <div className="pe-specs__header">
          <span className="pe-label-text">Specs</span>
          <button type="button" className="pe-btn pe-btn--xs" onClick={addSpec}>+ Add</button>
        </div>
        {specs.map((spec, i) => (
          <div key={i} className="pe-specs__row">
            <input
              value={spec.label}
              onChange={(e) => updateSpec(i, "label", e.target.value)}
              placeholder="Label"
              className="pe-specs__label"
            />
            <input
              value={spec.value}
              onChange={(e) => updateSpec(i, "value", e.target.value)}
              placeholder="Value"
              className="pe-specs__value"
            />
            <button type="button" className="pe-btn pe-btn--xs pe-btn--danger" onClick={() => removeSpec(i)}>×</button>
          </div>
        ))}
      </div>
    </div>
  );
}
