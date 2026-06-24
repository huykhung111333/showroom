import { useMemo, useRef } from "react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { normalizeTargetNames } from "../../canvas/variantMaterials";

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function ColorRow({
  color,
  errors,
  isDefault,
  isPreview,
  materialOptions,
  onPreview,
  onRemove,
  onSetDefault,
  onUpdate,
  onDragStart,
  onDrop,
}) {
  return (
    <div
      className={`pe-variant-row pe-variant-row--stacked${isPreview ? " pe-variant-row--preview" : ""}`}
      draggable
      onDragStart={onDragStart}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <div className="pe-variant-main-row">
        <span className="pe-variant-drag" aria-hidden="true">::</span>
        <input
          type="color"
          className="pe-variant-swatch"
          value={HEX_RE.test(color.value ?? "") ? color.value : "#ffffff"}
          onChange={(e) => onUpdate({ value: e.target.value })}
          title="Pick color"
        />
        <input
          type="text"
          className="pe-input pe-variant-label"
          value={color.label}
          onChange={(e) => onUpdate({ label: e.target.value })}
          placeholder="Label"
          aria-label="Color label"
        />
        <input
          type="text"
          className="pe-input pe-variant-hex"
          value={color.value || ""}
          onChange={(e) => onUpdate({ value: e.target.value })}
          placeholder="#ffffff"
          aria-label="Hex value"
        />
      </div>

      <TargetSelect
        label="Apply to"
        materialOptions={materialOptions}
        value={color.targetMaterialNames}
        onChange={(targetMaterialNames) => onUpdate({ targetMaterialNames })}
      />

      <div className="pe-variant-actions-row">
        <label className="pe-variant-preserve" title="Preserve original model texture">
          <input
            type="checkbox"
            checked={Boolean(color.preserveOriginal)}
            onChange={(e) => onUpdate({ preserveOriginal: e.target.checked })}
          />
          <span>Orig.</span>
        </label>
        <label className="pe-variant-default" title="Set as default color">
          <input
            type="radio"
            name="defaultColor"
            checked={isDefault}
            onChange={() => onSetDefault(color.id)}
            onClick={() => isDefault && onSetDefault(null)}
          />
          <span>Default</span>
        </label>
        <button type="button" className="pe-btn pe-btn--sm" onClick={onPreview}>
          {isPreview ? "Previewing" : "Preview"}
        </button>
        <button
          type="button"
          className="pe-variant-remove"
          onClick={onRemove}
          aria-label={`Remove color ${color.label}`}
        >
          x
        </button>
      </div>

      {errors.length > 0 && <VariantErrors errors={errors} />}
    </div>
  );
}

function MaterialRow({
  errors,
  isDefault,
  isPreview,
  material,
  materialOptions,
  onPreview,
  onRemove,
  onSetDefault,
  onUpdate,
  onDragStart,
  onDrop,
}) {
  return (
    <div
      className={`pe-variant-row pe-variant-row--stacked${isPreview ? " pe-variant-row--preview" : ""}`}
      draggable
      onDragStart={onDragStart}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <div className="pe-variant-main-row">
        <span className="pe-variant-drag" aria-hidden="true">::</span>
        <input
          type="text"
          className="pe-input pe-variant-label"
          value={material.label}
          onChange={(e) => onUpdate({ label: e.target.value })}
          placeholder="Label"
          aria-label="Material label"
        />
        <label className="pe-variant-num-label">
          <span>Rough</span>
          <input
            type="number"
            className="pe-input pe-variant-num"
            min="0"
            max="1"
            step="0.01"
            value={material.roughness ?? ""}
            onChange={(e) => onUpdate({ roughness: e.target.value === "" ? null : Number(e.target.value) })}
            aria-label="Roughness"
          />
        </label>
        <label className="pe-variant-num-label">
          <span>Metal</span>
          <input
            type="number"
            className="pe-input pe-variant-num"
            min="0"
            max="1"
            step="0.01"
            value={material.metalness ?? ""}
            onChange={(e) => onUpdate({ metalness: e.target.value === "" ? null : Number(e.target.value) })}
            aria-label="Metalness"
          />
        </label>
      </div>

      <TargetSelect
        label="Apply to"
        materialOptions={materialOptions}
        value={material.targetMaterialNames}
        onChange={(targetMaterialNames) => onUpdate({ targetMaterialNames })}
      />

      <div className="pe-variant-actions-row">
        <label className="pe-variant-preserve" title="Preserve original model material">
          <input
            type="checkbox"
            checked={Boolean(material.preserveOriginal)}
            onChange={(e) => onUpdate({ preserveOriginal: e.target.checked })}
          />
          <span>Orig.</span>
        </label>
        <label className="pe-variant-default" title="Set as default material">
          <input
            type="radio"
            name="defaultMaterial"
            checked={isDefault}
            onChange={() => onSetDefault(material.id)}
            onClick={() => isDefault && onSetDefault(null)}
          />
          <span>Default</span>
        </label>
        <button type="button" className="pe-btn pe-btn--sm" onClick={onPreview}>
          {isPreview ? "Previewing" : "Preview"}
        </button>
        <button
          type="button"
          className="pe-variant-remove"
          onClick={onRemove}
          aria-label={`Remove material ${material.label}`}
        >
          x
        </button>
      </div>

      {errors.length > 0 && <VariantErrors errors={errors} />}
    </div>
  );
}

function TargetSelect({ label, materialOptions, onChange, value }) {
  const selected = normalizeTargetNames(value);
  return (
    <label className="pe-variant-targets">
      <span>{label}</span>
      <select
        multiple
        className="pe-input"
        value={selected}
        onChange={(event) => {
          onChange(Array.from(event.currentTarget.selectedOptions, (option) => option.value));
        }}
        disabled={materialOptions.length === 0}
      >
        {materialOptions.map((option) => (
          <option key={option.name} value={option.name}>
            {option.name} ({option.meshCount})
          </option>
        ))}
      </select>
    </label>
  );
}

function VariantErrors({ errors }) {
  return (
    <ul className="pe-variant-errors">
      {errors.map((error) => <li key={error}>{error}</li>)}
    </ul>
  );
}

function MaterialTargetList({ materialOptions, onSelect, selectedName }) {
  if (materialOptions.length === 0) return null;
  return (
    <div className="pe-material-target-list" aria-label="GLB material targets">
      {materialOptions.map((option) => (
        <button
          type="button"
          key={option.name}
          className={`pe-material-target-item${selectedName === option.name ? " pe-material-target-item--active" : ""}`}
          onClick={() => onSelect(selectedName === option.name ? null : option.name)}
        >
          <span>{option.name}</span>
          <small>{option.meshCount} mesh{option.meshCount === 1 ? "" : "es"}</small>
        </button>
      ))}
    </div>
  );
}

export function VariantsPanel() {
  const colors = useProductEditorStore((s) => s.draftConfig.colors ?? []);
  const materials = useProductEditorStore((s) => s.draftConfig.materials ?? []);
  const defaultColorId = useProductEditorStore((s) => s.draftConfig.defaultColorId);
  const defaultMaterialId = useProductEditorStore((s) => s.draftConfig.defaultMaterialId);
  const modelMaterialOptions = useProductEditorStore((s) => s.modelMaterialOptions);
  const selectedMaterialTargetName = useProductEditorStore((s) => s.selectedMaterialTargetName);
  const previewColorId = useProductEditorStore((s) => s.previewColorId);
  const previewMaterialId = useProductEditorStore((s) => s.previewMaterialId);

  const addColor = useProductEditorStore((s) => s.addColor);
  const updateColor = useProductEditorStore((s) => s.updateColor);
  const removeColor = useProductEditorStore((s) => s.removeColor);
  const setDefaultColor = useProductEditorStore((s) => s.setDefaultColor);
  const setPreviewColor = useProductEditorStore((s) => s.setPreviewColor);
  const addMaterial = useProductEditorStore((s) => s.addMaterial);
  const updateMaterial = useProductEditorStore((s) => s.updateMaterial);
  const removeMaterial = useProductEditorStore((s) => s.removeMaterial);
  const setDefaultMaterial = useProductEditorStore((s) => s.setDefaultMaterial);
  const setPreviewMaterial = useProductEditorStore((s) => s.setPreviewMaterial);
  const setSelectedMaterialTarget = useProductEditorStore((s) => s.setSelectedMaterialTarget);
  const resetVariantPreview = useProductEditorStore((s) => s.resetVariantPreview);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);

  const colorDragRef = useRef(null);
  const materialDragRef = useRef(null);
  const validation = useMemo(
    () => validateVariants({ colors, defaultColorId, defaultMaterialId, materials, modelMaterialOptions }),
    [colors, defaultColorId, defaultMaterialId, materials, modelMaterialOptions],
  );

  function reorderColors(from, to) {
    if (from === to) return;
    const next = [...colors];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    updateConfig({ colors: next });
  }

  function reorderMaterials(from, to) {
    if (from === to) return;
    const next = [...materials];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    updateConfig({ materials: next });
  }

  return (
    <div className="pe-panel">
      <div className="pe-variants-toolbar">
        <div>
          <h3 className="pe-panel-title">Variant preview</h3>
          <p className="pe-muted">
            {modelMaterialOptions.length > 0
              ? `${modelMaterialOptions.length} model material targets detected.`
              : "Load a model to detect material targets."}
          </p>
        </div>
        <button type="button" className="pe-btn pe-btn--sm" onClick={resetVariantPreview}>
          Reset preview
        </button>
      </div>
      <MaterialTargetList
        materialOptions={modelMaterialOptions}
        onSelect={setSelectedMaterialTarget}
        selectedName={selectedMaterialTargetName}
      />

      <div className="pe-variants-section">
        <div className="pe-variants-section-header">
          <h3 className="pe-panel-title">Colors</h3>
          <button type="button" className="pe-btn pe-btn--sm" onClick={addColor}>
            + Add
          </button>
        </div>
        {colors.length === 0 && (
          <p className="pe-muted">No colors defined - click Add to create one.</p>
        )}
        {colors.map((color, index) => (
          <ColorRow
            key={color.id}
            color={color}
            errors={validation.colors.get(color.id) ?? []}
            isDefault={defaultColorId === color.id}
            isPreview={previewColorId === color.id}
            materialOptions={modelMaterialOptions}
            onUpdate={(patch) => updateColor(color.id, patch)}
            onPreview={() => setPreviewColor(color.id)}
            onRemove={() => removeColor(color.id)}
            onSetDefault={setDefaultColor}
            onDragStart={() => { colorDragRef.current = index; }}
            onDrop={() => {
              if (colorDragRef.current !== null) {
                reorderColors(colorDragRef.current, index);
                colorDragRef.current = null;
              }
            }}
          />
        ))}
      </div>

      <div className="pe-variants-divider" />

      <div className="pe-variants-section">
        <div className="pe-variants-section-header">
          <h3 className="pe-panel-title">Materials</h3>
          <button type="button" className="pe-btn pe-btn--sm" onClick={addMaterial}>
            + Add
          </button>
        </div>
        {materials.length === 0 && (
          <p className="pe-muted">No materials defined - click Add to create one.</p>
        )}
        {materials.map((mat, index) => (
          <MaterialRow
            key={mat.id}
            material={mat}
            errors={validation.materials.get(mat.id) ?? []}
            isDefault={defaultMaterialId === mat.id}
            isPreview={previewMaterialId === mat.id}
            materialOptions={modelMaterialOptions}
            onUpdate={(patch) => updateMaterial(mat.id, patch)}
            onPreview={() => setPreviewMaterial(mat.id)}
            onRemove={() => removeMaterial(mat.id)}
            onSetDefault={setDefaultMaterial}
            onDragStart={() => { materialDragRef.current = index; }}
            onDrop={() => {
              if (materialDragRef.current !== null) {
                reorderMaterials(materialDragRef.current, index);
                materialDragRef.current = null;
              }
            }}
          />
        ))}
      </div>
    </div>
  );
}

function validateVariants({ colors, defaultColorId, defaultMaterialId, materials, modelMaterialOptions }) {
  const availableTargets = new Set(modelMaterialOptions.map((option) => option.name));
  const colorIds = new Set();
  const materialIds = new Set();
  const colorErrors = new Map();
  const materialErrors = new Map();

  for (const color of colors) {
    const errors = [];
    if (!String(color.label ?? "").trim()) errors.push("Label is required.");
    if (color.value && !HEX_RE.test(color.value)) errors.push("Hex must be #fff or #ffffff.");
    if (colorIds.has(color.id)) errors.push("Duplicate color id.");
    colorIds.add(color.id);
    validateTargets(color.targetMaterialNames, availableTargets, errors);
    colorErrors.set(color.id, errors);
  }

  for (const material of materials) {
    const errors = [];
    if (!String(material.label ?? "").trim()) errors.push("Label is required.");
    if (!isUnitOrNull(material.roughness)) errors.push("Roughness must be between 0 and 1.");
    if (!isUnitOrNull(material.metalness)) errors.push("Metalness must be between 0 and 1.");
    if (materialIds.has(material.id)) errors.push("Duplicate material id.");
    materialIds.add(material.id);
    validateTargets(material.targetMaterialNames, availableTargets, errors);
    materialErrors.set(material.id, errors);
  }

  if (defaultColorId && !colorIds.has(defaultColorId)) {
    colorErrors.set(defaultColorId, ["Default color does not exist."]);
  }
  if (defaultMaterialId && !materialIds.has(defaultMaterialId)) {
    materialErrors.set(defaultMaterialId, ["Default material does not exist."]);
  }

  return { colors: colorErrors, materials: materialErrors };
}

function validateTargets(value, availableTargets, errors) {
  const targets = normalizeTargetNames(value);
  if (targets.length === 0) {
    errors.push("Select at least one model material target.");
    return;
  }
  const missing = targets.filter((target) => !availableTargets.has(target));
  if (missing.length > 0) {
    errors.push(`Missing target: ${missing.join(", ")}`);
  }
}

function isUnitOrNull(value) {
  return value == null || (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1);
}
