import { useRef } from "react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

// ── Colors section ────────────────────────────────────────────────────────────

function ColorRow({ color, isDefault, onUpdate, onRemove, onSetDefault, onDragStart, onDrop }) {
  return (
    <div
      className="pe-variant-row"
      draggable
      onDragStart={onDragStart}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <span className="pe-variant-drag">⠿</span>
      <input
        type="color"
        className="pe-variant-swatch"
        value={color.value || "#ffffff"}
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
      <button
        type="button"
        className="pe-variant-remove"
        onClick={onRemove}
        aria-label={`Remove color ${color.label}`}
      >
        ✕
      </button>
    </div>
  );
}

// ── Materials section ─────────────────────────────────────────────────────────

function MaterialRow({ material, isDefault, onUpdate, onRemove, onSetDefault, onDragStart, onDrop }) {
  return (
    <div
      className="pe-variant-row"
      draggable
      onDragStart={onDragStart}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <span className="pe-variant-drag">⠿</span>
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
      <button
        type="button"
        className="pe-variant-remove"
        onClick={onRemove}
        aria-label={`Remove material ${material.label}`}
      >
        ✕
      </button>
    </div>
  );
}

// ── Panel ─────────────────────────────────────────────────────────────────────

export function VariantsPanel() {
  const colors = useProductEditorStore((s) => s.draftConfig.colors ?? []);
  const materials = useProductEditorStore((s) => s.draftConfig.materials ?? []);
  const defaultColorId = useProductEditorStore((s) => s.draftConfig.defaultColorId);
  const defaultMaterialId = useProductEditorStore((s) => s.draftConfig.defaultMaterialId);

  const addColor = useProductEditorStore((s) => s.addColor);
  const updateColor = useProductEditorStore((s) => s.updateColor);
  const removeColor = useProductEditorStore((s) => s.removeColor);
  const setDefaultColor = useProductEditorStore((s) => s.setDefaultColor);
  const addMaterial = useProductEditorStore((s) => s.addMaterial);
  const updateMaterial = useProductEditorStore((s) => s.updateMaterial);
  const removeMaterial = useProductEditorStore((s) => s.removeMaterial);
  const setDefaultMaterial = useProductEditorStore((s) => s.setDefaultMaterial);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);

  const colorDragRef = useRef(null);
  const materialDragRef = useRef(null);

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
      {/* Colors */}
      <div className="pe-variants-section">
        <div className="pe-variants-section-header">
          <h3 className="pe-panel-title">Colors</h3>
          <button type="button" className="pe-btn pe-btn--sm" onClick={addColor}>
            + Add
          </button>
        </div>
        {colors.length === 0 && (
          <p className="pe-muted">No colors defined — click Add to create one.</p>
        )}
        {colors.map((color, index) => (
          <ColorRow
            key={color.id}
            color={color}
            isDefault={defaultColorId === color.id}
            onUpdate={(patch) => updateColor(color.id, patch)}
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

      {/* Materials */}
      <div className="pe-variants-section">
        <div className="pe-variants-section-header">
          <h3 className="pe-panel-title">Materials</h3>
          <button type="button" className="pe-btn pe-btn--sm" onClick={addMaterial}>
            + Add
          </button>
        </div>
        {materials.length === 0 && (
          <p className="pe-muted">No materials defined — click Add to create one.</p>
        )}
        {materials.map((mat, index) => (
          <MaterialRow
            key={mat.id}
            material={mat}
            isDefault={defaultMaterialId === mat.id}
            onUpdate={(patch) => updateMaterial(mat.id, patch)}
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
