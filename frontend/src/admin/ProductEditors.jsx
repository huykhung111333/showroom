import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AdvancedJsonEditor, FieldError, Vector3Fields, useDragReorder } from "./AdminCommon";
import {
  createRecord,
  moveItem,
  normalizeTourOrder,
  validateCollection,
} from "./productEditorModel";

export function BasicProductFields({ assets, fieldErrors = {}, form, mode, modelUploadSlot, onValidateAsset, update, validating }) {
  const { t } = useTranslation("admin");
  const selectedAsset = assets.find((asset) => asset.key === form.modelKey) ?? form.modelAsset;
  return (
    <>
      <fieldset className="admin-fieldset">
        <legend>{t("productForm.basicInfoLegend")}</legend>
        <label><span>{t("productForm.idSlugLabel")}</span><input value={form.id} disabled={mode === "edit"} onChange={(e) => update({ id: e.target.value })} /></label>
        <FieldError error={fieldErrors.id} />
        <label><span>{t("productForm.nameLabel")}</span><input value={form.name} onChange={(e) => update({ name: e.target.value })} /></label>
        <FieldError error={fieldErrors.name} />
        <label><span>{t("productForm.descriptionLabel")}</span><textarea rows={3} value={form.description} onChange={(event) => update({ description: event.target.value })} /></label>
      </fieldset>
      <fieldset className="admin-fieldset">
        <legend>{t("productForm.assetLegend")}</legend>
        <label><span>{t("productForm.modelKeyLabel")}</span><input value={form.modelKey} placeholder="models/chair/model.glb" onChange={(e) => update({ modelKey: e.target.value, modelAsset: null })} /></label>
        <FieldError error={fieldErrors.modelKey} />
        <label><span>{t("productForm.selectModelAssetLabel")}</span><select aria-label={t("productForm.selectModelAssetLabel")} value={assets.some((asset) => asset.key === form.modelKey) ? form.modelKey : ""} onChange={(event) => update({ modelKey: event.target.value, modelAsset: assets.find((asset) => asset.key === event.target.value) ?? null })}><option value="">{t("productForm.enterKeyManually")}</option>{assets.map((asset) => <option key={asset.id} value={asset.key}>{asset.key} ({asset.status})</option>)}</select></label>
        {modelUploadSlot}
        {selectedAsset && (
          <div className="admin-asset-inline">
            <span className={`admin-status admin-status-${selectedAsset.status?.toLowerCase()}`}>{selectedAsset.status}</span>
            <button type="button" disabled={validating} onClick={() => onValidateAsset(selectedAsset)}>{validating ? t("assets.validating") : t("productForm.validateModelAsset")}</button>
          </div>
        )}
        {selectedAsset && selectedAsset.status !== "READY" && (
          <p className="admin-field-error" role="alert">
            {t("productForm.modelNotReadyWarning")}
          </p>
        )}
        <p className="admin-hint">{t("productForm.storageKeyHint")}</p>
      </fieldset>
    </>
  );
}

export function ColorsEditor({ form, update }) {
  const { t } = useTranslation("admin");
  const setItems = (colors) => update({ colors });
  const { dragHandleProps } = useDragReorder(form.colors, setItems);
  return (
    <EditorSection title={t("productForm.colorsLegend")} addLabel={t("productForm.addColor")} onAdd={() => setItems([...form.colors, createRecord("color")])} advanced={<Advanced form={form} name="colors" update={update} />}>
      {form.colors.map((item, index) => (
        <RecordCard key={item.id || index} title={item.label || t("productForm.colorDefaultTitle", { n: index + 1 })} items={form.colors} index={index} setItems={setItems} dragProps={dragHandleProps(index)}>
          <TextField label={t("productForm.idLabel")} value={item.id} onChange={(id) => updateItem(form.colors, index, { id }, setItems)} />
          <TextField label={t("productForm.labelLabel")} value={item.label} onChange={(label) => updateItem(form.colors, index, { label }, setItems)} />
          <label><span>{t("productForm.hexValueLabel")}</span><div className="admin-color-input"><input type="color" value={validPickerValue(item.value)} onChange={(event) => updateItem(form.colors, index, { value: event.target.value }, setItems)} /><input aria-label={t("productForm.hexValueAriaLabel", { n: index + 1 })} value={item.value ?? ""} onChange={(event) => updateItem(form.colors, index, { value: event.target.value || null }, setItems)} /></div></label>
          <Checkbox label={t("productForm.preserveOriginalColor")} checked={item.preserveOriginal} onChange={(preserveOriginal) => updateItem(form.colors, index, { preserveOriginal }, setItems)} />
          <Checkbox label={t("productForm.defaultColor")} checked={form.defaultColorId === item.id} onChange={(checked) => update({ defaultColorId: checked ? item.id : "" })} />
          <DeleteButton onClick={() => setItems(form.colors.filter((_, itemIndex) => itemIndex !== index))} />
        </RecordCard>
      ))}
    </EditorSection>
  );
}

export function MaterialsEditor({ form, update }) {
  const { t } = useTranslation("admin");
  const setItems = (materials) => update({ materials });
  const { dragHandleProps } = useDragReorder(form.materials, setItems);
  return (
    <EditorSection title={t("productForm.materialsLegend")} addLabel={t("productForm.addMaterial")} onAdd={() => setItems([...form.materials, createRecord("material")])} advanced={<Advanced form={form} name="materials" update={update} />}>
      {form.materials.map((item, index) => (
        <RecordCard key={item.id || index} title={item.label || t("productForm.materialDefaultTitle", { n: index + 1 })} items={form.materials} index={index} setItems={setItems} dragProps={dragHandleProps(index)}>
          <TextField label={t("productForm.idLabel")} value={item.id} onChange={(id) => updateItem(form.materials, index, { id }, setItems)} />
          <TextField label={t("productForm.labelLabel")} value={item.label} onChange={(label) => updateItem(form.materials, index, { label }, setItems)} />
          <OptionalUnitField label={t("productForm.roughnessLabel")} value={item.roughness} onChange={(roughness) => updateItem(form.materials, index, { roughness }, setItems)} />
          <OptionalUnitField label={t("productForm.metalnessLabel")} value={item.metalness} onChange={(metalness) => updateItem(form.materials, index, { metalness }, setItems)} />
          <Checkbox label={t("productForm.preserveOriginalMaterial")} checked={item.preserveOriginal} onChange={(preserveOriginal) => updateItem(form.materials, index, { preserveOriginal }, setItems)} />
          <Checkbox label={t("productForm.defaultMaterial")} checked={form.defaultMaterialId === item.id} onChange={(checked) => update({ defaultMaterialId: checked ? item.id : "" })} />
          <DeleteButton onClick={() => setItems(form.materials.filter((_, itemIndex) => itemIndex !== index))} />
        </RecordCard>
      ))}
    </EditorSection>
  );
}

export function HotspotsEditor({ form, update }) {
  const { t } = useTranslation("admin");
  const setItems = (hotspots) => update({ hotspots });
  const { dragHandleProps } = useDragReorder(form.hotspots, setItems);
  const [deleteError, setDeleteError] = useState(null);
  function remove(index) {
    const item = form.hotspots[index];
    if (form.tourSteps.some((step) => step.hotspotId === item.id)) {
      setDeleteError(t("productForm.hotspotDeleteReferencedError", { id: item.id }));
      return;
    }
    setDeleteError(null);
    setItems(form.hotspots.filter((_, itemIndex) => itemIndex !== index));
  }
  return (
    <EditorSection title={t("productForm.hotspotsLegend")} addLabel={t("productForm.addHotspot")} onAdd={() => { setDeleteError(null); setItems([...form.hotspots, createRecord("hotspot")]); }} advanced={<Advanced form={form} name="hotspots" update={update} />}>
      {deleteError && <p className="admin-field-error" role="alert" style={{ marginBottom: "0.5rem" }}>{deleteError}</p>}
      {form.hotspots.map((item, index) => (
        <RecordCard key={item.id || index} title={item.title || t("productForm.hotspotDefaultTitle", { n: index + 1 })} items={form.hotspots} index={index} setItems={setItems} dragProps={dragHandleProps(index)}>
          <TextField label={t("productForm.idLabel")} value={item.id} onChange={(id) => updateItem(form.hotspots, index, { id }, setItems)} />
          <TextField label={t("productForm.titleLabel")} value={item.title} onChange={(title) => updateItem(form.hotspots, index, { title }, setItems)} />
          <TextArea label={t("productForm.descriptionLabel")} value={item.description} onChange={(description) => updateItem(form.hotspots, index, { description }, setItems)} />
          {["markerPosition", "cameraPosition", "target"].map((field) => <Vector3Fields key={field} label={field} value={item[field]} onChange={(value) => updateItem(form.hotspots, index, { [field]: value }, setItems)} />)}
          <button type="button" onClick={() => setItems([...form.hotspots, createRecord("hotspot", item)])}>{t("productForm.duplicate")}</button>
          <DeleteButton onClick={() => remove(index)} />
        </RecordCard>
      ))}
    </EditorSection>
  );
}

export function TourStepsEditor({ form, update }) {
  const { t } = useTranslation("admin");
  const setItems = (tourSteps) => update({ tourSteps: normalizeTourOrder(tourSteps) });
  const { dragHandleProps } = useDragReorder(form.tourSteps, setItems);
  return (
    <EditorSection title={t("productForm.tourStepsLegend")} addLabel={t("productForm.addTourStep")} onAdd={() => setItems([...form.tourSteps, createRecord("step")])} advanced={<Advanced form={form} name="tourSteps" update={update} />}>
      {form.tourSteps.map((item, index) => (
        <RecordCard key={item.id || index} title={`${index + 1}. ${item.title || t("productForm.tourStepDefaultTitle")}`} items={form.tourSteps} index={index} setItems={setItems} dragProps={dragHandleProps(index)}>
          <TextField label={t("productForm.idLabel")} value={item.id} onChange={(id) => updateItem(form.tourSteps, index, { id }, setItems)} />
          <label><span>{t("productForm.hotspotFieldLabel")}</span><select value={item.hotspotId ?? ""} onChange={(event) => updateItem(form.tourSteps, index, { hotspotId: event.target.value || null }, setItems)}><option value="">{t("productForm.noHotspot")}</option>{form.hotspots.map((hotspot) => <option key={hotspot.id} value={hotspot.id}>{hotspot.title} ({hotspot.id})</option>)}</select></label>
          <TextField label={t("productForm.titleLabel")} value={item.title} onChange={(title) => updateItem(form.tourSteps, index, { title }, setItems)} />
          <TextArea label={t("productForm.descriptionLabel")} value={item.description} onChange={(description) => updateItem(form.tourSteps, index, { description }, setItems)} />
          {["cameraPosition", "target"].map((field) => <Vector3Fields key={field} label={field} value={item[field]} onChange={(value) => updateItem(form.tourSteps, index, { [field]: value }, setItems)} />)}
          <label><span>{t("productForm.durationLabel")}</span><input type="number" min="0.01" step="0.1" value={item.duration} onChange={(event) => updateItem(form.tourSteps, index, { duration: Number(event.target.value) }, setItems)} /></label>
          <DeleteButton onClick={() => setItems(form.tourSteps.filter((_, itemIndex) => itemIndex !== index))} />
        </RecordCard>
      ))}
    </EditorSection>
  );
}

function Advanced({ form, name, update }) {
  return <AdvancedJsonEditor label={name} value={form[name]} onApply={(value) => {
    const result = validateCollection(name, value, form);
    if (result.success) update({ [name]: result.value });
    return result;
  }} />;
}
function EditorSection({ title, addLabel, onAdd, advanced, children }) {
  return <fieldset className="admin-fieldset admin-editor-section"><legend>{title}</legend><div className="admin-section-actions"><button type="button" onClick={onAdd}>{addLabel}</button>{advanced}</div><div className="admin-record-list">{children}</div></fieldset>;
}
function RecordCard({ title, items, index, setItems, dragProps, children }) {
  const { t } = useTranslation("admin");
  return (
    <article className="admin-record" {...dragProps}>
      <div className="admin-record-header">
        <span className="admin-drag-handle" aria-hidden="true">⠿</span>
        <strong>{title}</strong>
        <div>
          <button type="button" disabled={index === 0} onClick={() => setItems(moveItem(items, index, -1))}>{t("productForm.moveUp")}</button>
          <button type="button" disabled={index === items.length - 1} onClick={() => setItems(moveItem(items, index, 1))}>{t("productForm.moveDown")}</button>
        </div>
      </div>
      {children}
    </article>
  );
}
function TextField({ label, value, onChange, ...props }) { return <label><span>{label}</span><input value={value} onChange={(event) => onChange(event.target.value)} {...props} /></label>; }
function TextArea({ label, value, onChange }) { return <label><span>{label}</span><textarea rows={2} value={value} onChange={(event) => onChange(event.target.value)} /></label>; }
function Checkbox({ label, checked, onChange }) { return <label className="admin-checkbox"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><span>{label}</span></label>; }
function DeleteButton({ onClick }) {
  const { t } = useTranslation("admin");
  return <button type="button" className="admin-danger-button" onClick={onClick}>{t("assets.deleteConfirm")}</button>;
}
function OptionalUnitField({ label, value, onChange }) {
  const { t } = useTranslation("admin");
  return <label><span>{t("productForm.optionalUnitHint", { label })}</span><input type="number" min="0" max="1" step="0.01" value={value ?? ""} onChange={(event) => onChange(event.target.value === "" ? null : Number(event.target.value))} /></label>;
}
function updateItem(items, index, patch, setItems) { setItems(items.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item)); }
function validPickerValue(value) { return /^#[0-9a-fA-F]{6}$/.test(value ?? "") ? value : "#ffffff"; }
