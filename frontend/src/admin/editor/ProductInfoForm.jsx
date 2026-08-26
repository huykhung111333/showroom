import { useTranslation } from "react-i18next";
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
  const { t } = useTranslation("editor");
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
    ? t("productInfoForm.slugFormatError")
    : null;

  return (
    <div className="pe-panel pe-panel--info">
      <h3 className="pe-panel-title">{t("productInfoForm.title")}</h3>

      <label className="pe-label">
        <span>{t("productInfoForm.name")}</span>
        <input
          data-editor-focus="name"
          value={draftConfig.name ?? ""}
          onChange={(e) => updateConfig({ name: e.target.value })}
          placeholder={t("productInfoForm.namePlaceholder")}
          aria-label={t("productInfoForm.namePlaceholder")}
        />
      </label>

      <div className="pe-label">
        <div className="pe-slug-header">
          <span>{t("productInfoForm.slug")}</span>
          <button type="button" className="pe-btn pe-btn--link" onClick={handleGenerateSlug}>
            {t("productInfoForm.slugFromName")}
          </button>
        </div>
        <input
          data-editor-focus="slug"
          className="pe-input pe-slug-input"
          value={slugValue}
          onChange={(e) => updateConfig({ slug: e.target.value })}
          placeholder="my-product-name"
          aria-label={t("productInfoForm.slugAriaLabel")}
          spellCheck={false}
        />
        {slugFormatError
          ? <span className="pe-slug-error" role="alert">{slugFormatError}</span>
          : <span className="pe-hint">{t("productInfoForm.slugHint")}</span>
        }
      </div>

      <label className="pe-label">
        <span>{t("productInfoForm.tagline")}</span>
        <input
          value={productInfo.tagline ?? ""}
          onChange={(e) => updateInfo({ tagline: e.target.value })}
          placeholder={t("productInfoForm.taglinePlaceholder")}
        />
      </label>

      <label className="pe-label">
        <span>{t("productInfoForm.description")}</span>
        <textarea
          rows={3}
          value={draftConfig.description ?? ""}
          onChange={(e) => updateConfig({ description: e.target.value })}
          placeholder={t("productInfoForm.descriptionPlaceholder")}
        />
      </label>

      <details className="pe-product-info-advanced">
        <summary>{t("productInfoForm.additionalDetails")}</summary>
      <fieldset className="pe-fieldset">
        <legend className="pe-label-text">{t("productInfoForm.callToAction")}</legend>
        <label className="pe-label">
          <span>{t("productInfoForm.ctaLabel")}</span>
          <input
            value={productInfo.cta?.label ?? ""}
            onChange={(e) => updateInfo({ cta: { ...productInfo.cta, label: e.target.value } })}
            placeholder={t("productInfoForm.ctaLabelPlaceholder")}
          />
        </label>
        <label className="pe-label">
          <span>{t("productInfoForm.ctaUrl")}</span>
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
          <span className="pe-label-text">{t("productInfoForm.specs")}</span>
          <button type="button" className="pe-btn pe-btn--xs" onClick={addSpec}>{t("productInfoForm.addSpec")}</button>
        </div>
        {specs.map((spec, i) => (
          <div key={i} className="pe-specs__row">
            <input
              value={spec.label}
              onChange={(e) => updateSpec(i, "label", e.target.value)}
              placeholder={t("productInfoForm.specLabelPlaceholder")}
              className="pe-specs__label"
            />
            <input
              value={spec.value}
              onChange={(e) => updateSpec(i, "value", e.target.value)}
              placeholder={t("productInfoForm.specValuePlaceholder")}
              className="pe-specs__value"
            />
            <button type="button" className="pe-btn pe-btn--xs pe-btn--danger" onClick={() => removeSpec(i)} aria-label={t("productInfoForm.removeSpec")}>×</button>
          </div>
        ))}
      </div>
      </details>
    </div>
  );
}
