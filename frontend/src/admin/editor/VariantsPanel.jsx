import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { createPortal } from "react-dom";
import { Crosshair, Eraser, Eye, Layers, LockKeyhole, Plus, RotateCcw, Star, Target, Trash2, X } from "lucide-react";
import { Tooltip } from "../../components/ui/Tooltip";
import { ORIGINAL_COLOR_ID, useProductEditorStore } from "../../stores/useProductEditorStore";
import { normalizeTargetNames } from "../../canvas/variantMaterials";
import { EditorIconButton } from "./EditorIconButton";

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function ColorRow({
  color,
  errors,
  warnings,
  isDefault,
  isPreview,
  materialOptions,
  selectedTargetName,
  onPreview,
  onRemove,
  onSetDefault,
  onUpdate,
  onDragStart,
  onDrop,
}) {
  const { t } = useTranslation("editor");
  const isOriginal = color.id === ORIGINAL_COLOR_ID;
  return (
    <div
      className={`pe-variant-card${isPreview ? " pe-variant-card--preview" : ""}${isOriginal ? " pe-variant-card--system" : ""}`}
      draggable={!isOriginal}
      onDragStart={isOriginal ? undefined : onDragStart}
      onDragOver={(e) => e.preventDefault()}
      onDrop={isOriginal ? undefined : onDrop}
    >
      <div className="pe-variant-card-main pe-variant-card-main--color">
        <span className="pe-variant-drag" aria-hidden="true">{isOriginal ? "" : "::"}</span>
        <label className="pe-variant-swatch-wrap">
          <span className="sr-only">{isOriginal ? t("variantsPanel.originalModelColor") : t("variantsPanel.pickColor")}</span>
          <input
            type="color"
            className="pe-variant-swatch"
            value={HEX_RE.test(color.value ?? "") ? color.value : "#ffffff"}
            disabled={isOriginal}
            onChange={(e) => onUpdate({ value: e.target.value })}
            title={t("variantsPanel.pickColor")}
          />
        </label>
        <div className="pe-variant-field-stack">
          <span>{t("variantsPanel.name")}</span>
          <input
            type="text"
            className="pe-input pe-variant-label"
            value={isOriginal ? t("variantsPanel.originalLabel") : color.label}
            disabled={isOriginal}
            onChange={(e) => onUpdate({ label: e.target.value })}
            placeholder={t("variantsPanel.label")}
            aria-label={t("variantsPanel.colorLabel")}
          />
        </div>
        <div className="pe-variant-field-stack pe-variant-field-stack--hex">
          <span>{t("variantsPanel.hex")}</span>
          <input
            type="text"
            className="pe-input pe-variant-hex"
            value={color.value || ""}
            disabled={isOriginal}
            onChange={(e) => onUpdate({ value: e.target.value })}
            placeholder="#ffffff"
            aria-label={t("variantsPanel.hexValue")}
          />
        </div>
      </div>

      <div className="pe-variant-compact-row">
        {isOriginal ? (
          <div className="pe-variant-system-note">
            {t("variantsPanel.usesOriginalColors")}
          </div>
        ) : (
          <TargetSelect
            label={t("variantsPanel.applyTo")}
            materialOptions={materialOptions}
            preserveOriginal={Boolean(color.preserveOriginal)}
            selectedTargetName={selectedTargetName}
            value={color.targetMaterialNames}
            onChange={(targetMaterialNames) => onUpdate({ targetMaterialNames })}
          />
        )}

        <VariantActions
          defaultName="defaultColor"
          isDefault={isDefault}
          isPreview={isPreview}
          preserveOriginal={Boolean(color.preserveOriginal)}
          preserveTitle={t("variantsPanel.preserveOriginalTexture")}
          removeLabel={t("variantsPanel.removeColorNamed", { name: color.label })}
          showPreserve={!isOriginal}
          showRemove={!isOriginal}
          onPreview={onPreview}
          onRemove={onRemove}
          onSetDefault={() => onSetDefault(isDefault ? null : color.id)}
          onTogglePreserve={(checked) => onUpdate({ preserveOriginal: checked })}
        />
      </div>

      {(errors.length > 0 || warnings.length > 0) && <VariantMessages errors={errors} warnings={warnings} />}
    </div>
  );
}

function MaterialRow({
  errors,
  warnings,
  isDefault,
  isPreview,
  material,
  materialOptions,
  selectedTargetName,
  onPreview,
  onRemove,
  onSetDefault,
  onUpdate,
  onDragStart,
  onDrop,
}) {
  const { t } = useTranslation("editor");
  return (
    <div
      className={`pe-variant-card${isPreview ? " pe-variant-card--preview" : ""}`}
      draggable
      onDragStart={onDragStart}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <div className="pe-variant-card-main pe-variant-card-main--material">
        <span className="pe-variant-drag" aria-hidden="true">::</span>
        <div className="pe-variant-material-chip" aria-hidden="true" />
        <div className="pe-variant-field-stack">
          <span>{t("variantsPanel.name")}</span>
          <input
            type="text"
            className="pe-input pe-variant-label"
            value={material.label}
            onChange={(e) => onUpdate({ label: e.target.value })}
            placeholder={t("variantsPanel.label")}
            aria-label={t("variantsPanel.materialLabel")}
          />
        </div>
        <label className="pe-variant-num-label">
          <span>{t("variantsPanel.rough")}</span>
          <input
            type="number"
            className="pe-input pe-variant-num"
            min="0"
            max="1"
            step="0.01"
            value={material.roughness ?? ""}
            onChange={(e) => onUpdate({ roughness: e.target.value === "" ? null : Number(e.target.value) })}
            aria-label={t("variantsPanel.roughness")}
          />
        </label>
        <label className="pe-variant-num-label">
          <span>{t("variantsPanel.metal")}</span>
          <input
            type="number"
            className="pe-input pe-variant-num"
            min="0"
            max="1"
            step="0.01"
            value={material.metalness ?? ""}
            onChange={(e) => onUpdate({ metalness: e.target.value === "" ? null : Number(e.target.value) })}
            aria-label={t("variantsPanel.metalness")}
          />
        </label>
      </div>

      <div className="pe-variant-compact-row">
        <TargetSelect
          label={t("variantsPanel.applyTo")}
          materialOptions={materialOptions}
          preserveOriginal={Boolean(material.preserveOriginal)}
          selectedTargetName={selectedTargetName}
          value={material.targetMaterialNames}
          onChange={(targetMaterialNames) => onUpdate({ targetMaterialNames })}
        />

        <VariantActions
          defaultName="defaultMaterial"
          isDefault={isDefault}
          isPreview={isPreview}
          preserveOriginal={Boolean(material.preserveOriginal)}
          preserveTitle={t("variantsPanel.preserveOriginalMaterial")}
          removeLabel={t("variantsPanel.removeMaterialNamed", { name: material.label })}
          onPreview={onPreview}
          onRemove={onRemove}
          onSetDefault={() => onSetDefault(isDefault ? null : material.id)}
          onTogglePreserve={(checked) => onUpdate({ preserveOriginal: checked })}
        />
      </div>

      {(errors.length > 0 || warnings.length > 0) && <VariantMessages errors={errors} warnings={warnings} />}
    </div>
  );
}

function VariantActions({
  defaultName,
  isDefault,
  isPreview,
  onPreview,
  onRemove,
  onSetDefault,
  onTogglePreserve,
  preserveOriginal,
  preserveTitle,
  removeLabel,
  showPreserve = true,
  showRemove = true,
}) {
  const { t } = useTranslation("editor");
  const previewTooltip = isPreview ? t("variantsPanel.currentlyPreviewing") : t("variantsPanel.previewThisVariant");
  return (
    <div className="pe-variant-actions-row">
      {showPreserve && (
        <Tooltip content={preserveTitle}>
          <label className={`pe-variant-icon-toggle${preserveOriginal ? " is-active" : ""}`}>
            <input
              type="checkbox"
              aria-label={preserveTitle}
              checked={preserveOriginal}
              onChange={(e) => onTogglePreserve(e.target.checked)}
            />
            <LockKeyhole size={13} strokeWidth={1.9} />
          </label>
        </Tooltip>
      )}
      <Tooltip content={t("variantsPanel.setAsDefault")}>
        <label className={`pe-variant-icon-toggle${isDefault ? " is-active" : ""}`}>
          <input
            type="radio"
            aria-label={t("variantsPanel.setAsDefault")}
            name={defaultName}
            checked={isDefault}
            onChange={onSetDefault}
            onClick={onSetDefault}
          />
          <Star size={13} strokeWidth={1.9} />
        </label>
      </Tooltip>
      <EditorIconButton
        active={isPreview}
        aria-label={previewTooltip}
        className="pe-variant-icon-button"
        tooltip={previewTooltip}
        tone={isPreview ? "framed" : "ghost"}
        onClick={onPreview}
      >
        <Eye size={13} strokeWidth={1.9} />
      </EditorIconButton>
      {showRemove && (
        <EditorIconButton
          aria-label={removeLabel}
          className="pe-variant-remove"
          tooltip={removeLabel}
          tone="danger"
          onClick={onRemove}
        >
          <Trash2 size={13} strokeWidth={1.9} />
        </EditorIconButton>
      )}
    </div>
  );
}

function TargetSelect({ label, materialOptions, onChange, preserveOriginal, selectedTargetName, value }) {
  const { t } = useTranslation("editor");
  const [expanded, setExpanded] = useState(false);
  const [popoverStyle, setPopoverStyle] = useState(null);
  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const selected = normalizeTargetNames(value);
  const selectedSet = new Set(selected);
  const canUseCanvasTarget = selectedTargetName && materialOptions.some((option) => option.name === selectedTargetName);
  const selectedSummary = resolveTargetSummary(t, selected, materialOptions);

  useEffect(() => {
    if (!expanded) return;

    function updatePopoverPosition() {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const margin = 8;
      const width = Math.min(272, window.innerWidth - margin * 2);
      const left = Math.min(Math.max(margin, rect.left), window.innerWidth - width - margin);
      const below = rect.bottom + 6;
      const maxTop = Math.max(margin, window.innerHeight - 288);
      setPopoverStyle({
        left: `${left}px`,
        maxHeight: `${Math.max(180, window.innerHeight - below - margin)}px`,
        top: `${Math.min(below, maxTop)}px`,
        width: `${width}px`,
      });
    }

    updatePopoverPosition();

    function handlePointerDown(event) {
      if (!containerRef.current?.contains(event.target) && !event.target.closest?.(".pe-variant-target-popover")) {
        setExpanded(false);
      }
    }

    function handleKeyDown(event) {
      if (event.key === "Escape") setExpanded(false);
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", updatePopoverPosition);
    window.addEventListener("scroll", updatePopoverPosition, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", updatePopoverPosition);
      window.removeEventListener("scroll", updatePopoverPosition, true);
    };
  }, [expanded]);

  function toggleTarget(name) {
    onChange(selectedSet.has(name)
      ? selected.filter((target) => target !== name)
      : [...selected, name]);
  }

  function applyCanvasTarget() {
    if (!canUseCanvasTarget || selectedSet.has(selectedTargetName)) return;
    onChange([...selected, selectedTargetName]);
  }

  return (
    <div className="pe-variant-targets" ref={containerRef}>
      <div className="pe-variant-targets-header">
        <span>{label}</span>
        <small>{t("variantsPanel.selectedCount", { count: selected.length })}</small>
      </div>
      {materialOptions.length === 0 ? (
        <p className="pe-variant-targets-empty">{t("variantsPanel.loadModelToDetectTargets")}</p>
      ) : (
        <>
          <button
            ref={triggerRef}
            type="button"
            className={`pe-variant-target-summary${selected.length === 0 ? " is-empty" : ""}`}
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            aria-label={t("variantsPanel.labelColonSummary", { label, summary: selectedSummary })}
          >
            <span>{selectedSummary}</span>
            <Tooltip content={expanded ? t("variantsPanel.hideTargetSelector") : t("variantsPanel.changeTargets")}>
              <small aria-hidden="true">
                <Target size={12} strokeWidth={2} />
              </small>
            </Tooltip>
          </button>
          {expanded && popoverStyle && createPortal(
            <div className="pe-variant-target-popover pe-editor-popover" style={popoverStyle} role="dialog" aria-label={t("variantsPanel.labelTargets", { label })}>
              <div className="pe-variant-target-popover__header">
                <strong>{label}</strong>
                <EditorIconButton aria-label={t("variantsPanel.closeTargetSelector")} className="pe-variant-icon-button" tooltip={t("variantsPanel.closeTargetSelector")} onClick={() => setExpanded(false)}>
                  <X size={13} strokeWidth={1.9} />
                </EditorIconButton>
              </div>
              <div className="pe-variant-target-actions">
                <EditorIconButton
                  aria-label={t("variantsPanel.useCanvasTarget")}
                  className="pe-variant-target-action"
                  tooltip={t("variantsPanel.useCanvasTarget")}
                  onClick={applyCanvasTarget}
                  disabled={!canUseCanvasTarget || selectedSet.has(selectedTargetName)}
                >
                  <Crosshair size={13} strokeWidth={1.9} />
                </EditorIconButton>
                <EditorIconButton
                  aria-label={t("variantsPanel.selectAllTargets")}
                  className="pe-variant-target-action"
                  tooltip={t("variantsPanel.selectAllTargets")}
                  onClick={() => onChange(materialOptions.map((option) => option.name))}
                  disabled={selected.length === materialOptions.length}
                >
                  <Layers size={13} strokeWidth={1.9} />
                </EditorIconButton>
                <EditorIconButton
                  aria-label={t("variantsPanel.clearSelectedTargets")}
                  className="pe-variant-target-action"
                  tooltip={t("variantsPanel.clearSelectedTargets")}
                  onClick={() => onChange([])}
                  disabled={selected.length === 0}
                >
                  <Eraser size={13} strokeWidth={1.9} />
                </EditorIconButton>
              </div>
              <div className="pe-variant-target-grid" role="group" aria-label={t("variantsPanel.labelMaterialTargets", { label })}>
                {materialOptions.map((option) => {
                  const isSelected = selectedSet.has(option.name);
                  const isCanvasSelected = selectedTargetName === option.name;
                  return (
                    <button
                      type="button"
                      key={option.name}
                      className={`pe-variant-target-chip${isSelected ? " is-selected" : ""}${isCanvasSelected ? " is-canvas-selected" : ""}`}
                      onClick={() => toggleTarget(option.name)}
                      aria-pressed={isSelected}
                      title={option.name}
                    >
                      <span>{option.name}</span>
                      <small>{t("variantsPanel.meshCount", { count: option.meshCount })}</small>
                    </button>
                  );
                })}
              </div>
            </div>,
            document.body,
          )}
          {preserveOriginal && selected.length === 0 && (
            <p className="pe-variant-targets-note">{t("variantsPanel.targetOptionalWhileOrig")}</p>
          )}
        </>
      )}
    </div>
  );
}

function resolveTargetSummary(t, selected, materialOptions) {
  if (selected.length === 0) return t("variantsPanel.noTargetSelected");
  if (selected.length === 1) {
    const option = materialOptions.find((item) => item.name === selected[0]);
    return option ? t("variantsPanel.nameDashMeshCount", { name: option.name, count: option.meshCount }) : selected[0];
  }
  return t("variantsPanel.targetsSelectedCount", { count: selected.length });
}

function VariantMessages({ errors, warnings }) {
  return (
    <ul className="pe-variant-errors">
      {errors.map((error) => <li key={error}>{error}</li>)}
      {warnings.map((warning) => <li className="pe-variant-warning" key={warning}>{warning}</li>)}
    </ul>
  );
}

function MaterialTargetList({ materialOptions, onSelect, selectedName }) {
  const { t } = useTranslation("editor");
  if (materialOptions.length === 0) return null;
  return (
    <div className="pe-material-target-list" aria-label={t("variantsPanel.glbMaterialTargets")}>
      {materialOptions.map((option) => (
        <button
          type="button"
          key={option.name}
          className={`pe-material-target-item${selectedName === option.name ? " pe-material-target-item--active" : ""}`}
          onClick={() => onSelect(selectedName === option.name ? null : option.name)}
        >
          <span>{option.name}</span>
          <small>{t("variantsPanel.meshCount", { count: option.meshCount })}</small>
        </button>
      ))}
    </div>
  );
}

export function VariantsPanel() {
  const { t } = useTranslation("editor");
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
    () => validateVariants(t, { colors, defaultColorId, defaultMaterialId, materials, modelMaterialOptions }),
    [colors, defaultColorId, defaultMaterialId, materials, modelMaterialOptions, t],
  );

  useEffect(() => {
    const reconciled = reconcileVariantTargets({ colors, materials, modelMaterialOptions });
    if (!reconciled.changed) return;
    // Synthetic fix-up, not a user-initiated edit — keep it out of undo
    // history so pressing Undo can't land on/re-trigger it (see history-note
    // in useProductEditorStore.updateConfig).
    updateConfig({ colors: reconciled.colors, materials: reconciled.materials }, { undo: false });
  }, [colors, materials, modelMaterialOptions, updateConfig]);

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
          <h3 className="pe-panel-title">{t("variantsPanel.variantPreview")}</h3>
          <p className="pe-muted">
            {modelMaterialOptions.length > 0
              ? t("variantsPanel.targetsDetectedCount", { count: modelMaterialOptions.length })
              : t("variantsPanel.loadModelToDetectMaterialTargets")}
          </p>
        </div>
        <EditorIconButton aria-label={t("variantsPanel.resetVariantPreview")} className="pe-variant-toolbar-action" tooltip={t("variantsPanel.resetVariantPreview")} onClick={resetVariantPreview}>
          <RotateCcw size={14} strokeWidth={1.9} />
        </EditorIconButton>
      </div>
      <MaterialTargetList
        materialOptions={modelMaterialOptions}
        onSelect={setSelectedMaterialTarget}
        selectedName={selectedMaterialTargetName}
      />

      <div className="pe-variants-section">
        <div className="pe-variants-section-header">
          <h3 className="pe-panel-title">{t("variantsPanel.colors")}</h3>
          <EditorIconButton aria-label={t("variantsPanel.addColorVariant")} className="pe-variant-toolbar-action" tooltip={t("variantsPanel.addColorVariant")} onClick={() => addColor(t("variantsPanel.newColorDefaultLabel"))}>
            <Plus size={14} strokeWidth={2} />
          </EditorIconButton>
        </div>
        {colors.length === 0 && (
          <p className="pe-muted">{t("variantsPanel.noColorsDefined")}</p>
        )}
        {colors.map((color, index) => (
          <ColorRow
            key={color.id}
            color={color}
            errors={validation.colors.get(color.id) ?? []}
            warnings={validation.colorWarnings.get(color.id) ?? []}
            isDefault={defaultColorId === color.id}
            isPreview={previewColorId === color.id}
            materialOptions={modelMaterialOptions}
            selectedTargetName={selectedMaterialTargetName}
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
          <h3 className="pe-panel-title">{t("variantsPanel.materials")}</h3>
          <EditorIconButton aria-label={t("variantsPanel.addMaterialVariant")} className="pe-variant-toolbar-action" tooltip={t("variantsPanel.addMaterialVariant")} onClick={() => addMaterial(t("variantsPanel.newMaterialDefaultLabel"))}>
            <Plus size={14} strokeWidth={2} />
          </EditorIconButton>
        </div>
        {materials.length === 0 && (
          <p className="pe-muted">{t("variantsPanel.noMaterialsDefined")}</p>
        )}
        {materials.map((mat, index) => (
          <MaterialRow
            key={mat.id}
            material={mat}
            errors={validation.materials.get(mat.id) ?? []}
            warnings={validation.materialWarnings.get(mat.id) ?? []}
            isDefault={defaultMaterialId === mat.id}
            isPreview={previewMaterialId === mat.id}
            materialOptions={modelMaterialOptions}
            selectedTargetName={selectedMaterialTargetName}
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

function validateVariants(t, { colors, defaultColorId, defaultMaterialId, materials, modelMaterialOptions }) {
  const availableTargets = new Set(modelMaterialOptions.map((option) => option.name));
  const colorIds = new Set();
  const materialIds = new Set();
  const colorErrors = new Map();
  const materialErrors = new Map();
  const colorWarnings = new Map();
  const materialWarnings = new Map();

  for (const color of colors) {
    const errors = [];
    if (!String(color.label ?? "").trim()) errors.push(t("variantsPanel.errors.labelRequired"));
    if (color.value && !HEX_RE.test(color.value)) errors.push(t("variantsPanel.errors.hexInvalid"));
    if (colorIds.has(color.id)) errors.push(t("variantsPanel.errors.duplicateColorId"));
    colorIds.add(color.id);
    const warnings = [];
    validateTargets(t, color.targetMaterialNames, availableTargets, errors, warnings, Boolean(color.preserveOriginal));
    colorErrors.set(color.id, errors);
    colorWarnings.set(color.id, warnings);
  }

  for (const material of materials) {
    const errors = [];
    if (!String(material.label ?? "").trim()) errors.push(t("variantsPanel.errors.labelRequired"));
    if (!isUnitOrNull(material.roughness)) errors.push(t("variantsPanel.errors.roughnessRange"));
    if (!isUnitOrNull(material.metalness)) errors.push(t("variantsPanel.errors.metalnessRange"));
    if (materialIds.has(material.id)) errors.push(t("variantsPanel.errors.duplicateMaterialId"));
    materialIds.add(material.id);
    const warnings = [];
    validateTargets(t, material.targetMaterialNames, availableTargets, errors, warnings, Boolean(material.preserveOriginal));
    materialErrors.set(material.id, errors);
    materialWarnings.set(material.id, warnings);
  }

  if (defaultColorId && !colorIds.has(defaultColorId)) {
    colorErrors.set(defaultColorId, [t("variantsPanel.errors.defaultColorMissing")]);
  }
  if (defaultMaterialId && !materialIds.has(defaultMaterialId)) {
    materialErrors.set(defaultMaterialId, [t("variantsPanel.errors.defaultMaterialMissing")]);
  }

  return { colors: colorErrors, colorWarnings, materials: materialErrors, materialWarnings };
}

function reconcileVariantTargets({ colors, materials, modelMaterialOptions }) {
  const available = modelMaterialOptions.map((option) => option.name).filter(Boolean);
  if (available.length !== 1) return { changed: false, colors, materials };
  const fallbackTarget = available[0];
  const availableSet = new Set(available);
  let changed = false;

  function reconcileEntry(entry) {
    const targets = normalizeTargetNames(entry.targetMaterialNames);
    if (targets.length === 0 || targets.some((target) => availableSet.has(target))) return entry;
    changed = true;
    return { ...entry, targetMaterialNames: [fallbackTarget] };
  }

  const nextColors = colors.map(reconcileEntry);
  const nextMaterials = materials.map(reconcileEntry);
  return { changed, colors: nextColors, materials: nextMaterials };
}

function validateTargets(t, value, availableTargets, errors, warnings, preserveOriginal = false) {
  const targets = normalizeTargetNames(value);
  if (targets.length === 0) {
    if (preserveOriginal) return;
    errors.push(t("variantsPanel.errors.selectAtLeastOneTarget"));
    return;
  }
  const missing = targets.filter((target) => !availableTargets.has(target));
  if (missing.length > 0) {
    if (availableTargets.size > 1) {
      warnings.push(t("variantsPanel.warnings.targetsNeedReview", { targets: missing.join(", ") }));
      return;
    }
    errors.push(t("variantsPanel.errors.missingTarget", { targets: missing.join(", ") }));
  }
}

function isUnitOrNull(value) {
  return value == null || (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1);
}
