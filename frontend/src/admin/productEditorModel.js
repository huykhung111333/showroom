const HEX_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function createEmptyProductForm() {
  return {
    id: "",
    name: "",
    description: "",
    modelKey: "",
    modelAsset: null,
    defaultColorId: "",
    defaultMaterialId: "",
    colors: [],
    materials: [],
    hotspots: [],
    tourSteps: [],
  };
}

export function mapProductConfigToForm(config) {
  return {
    id: config.id,
    name: config.name,
    description: config.description ?? "",
    modelKey: config.modelKey ?? config.modelUrl,
    modelAsset: config.modelAsset ?? null,
    defaultColorId: config.defaultColorId ?? "",
    defaultMaterialId: config.defaultMaterialId ?? "",
    colors: config.colors.map(pickColor),
    materials: config.materials.map(pickMaterial),
    hotspots: config.hotspots.map(pickHotspot),
    tourSteps: normalizeTourOrder(config.tourSteps.map(pickTourStep)),
  };
}

export function buildProductPayload(form) {
  return {
    id: form.id.trim(),
    name: form.name.trim(),
    description: form.description.trim() || null,
    modelUrl: form.modelKey.trim(),
    defaultColorId: form.defaultColorId || null,
    defaultMaterialId: form.defaultMaterialId || null,
    colors: form.colors.map(pickColor),
    materials: form.materials.map(pickMaterial),
    hotspots: form.hotspots.map(pickHotspot),
    tourSteps: normalizeTourOrder(form.tourSteps.map(pickTourStep)),
  };
}

export function validateProductForm(form) {
  const fieldErrors = { id: null, name: null, modelKey: null };
  const formErrors = [];

  if (!form.id?.trim()) fieldErrors.id = "Product ID is required.";
  if (!form.name?.trim()) fieldErrors.name = "Product name is required.";
  if (!form.modelKey?.trim()) fieldErrors.modelKey = "Model key is required.";

  validateIds(form.colors, "Color", formErrors);
  validateIds(form.materials, "Material", formErrors);
  validateIds(form.hotspots, "Hotspot", formErrors);
  validateIds(form.tourSteps, "Tour step", formErrors);

  form.colors.forEach((item, index) => {
    required(item.label, `Color ${index + 1} label`, formErrors);
    if (item.value && !HEX_PATTERN.test(item.value)) {
      formErrors.push(`Color "${item.id || index + 1}" must use a valid hex value.`);
    }
  });
  form.materials.forEach((item, index) => {
    required(item.label, `Material ${index + 1} label`, formErrors);
    validateOptionalUnit(item.roughness, `Material "${item.id}" roughness`, formErrors);
    validateOptionalUnit(item.metalness, `Material "${item.id}" metalness`, formErrors);
  });
  form.hotspots.forEach((item, index) => {
    required(item.title, `Hotspot ${index + 1} title`, formErrors);
    validateVector(item.markerPosition, `Hotspot "${item.id}" marker position`, formErrors);
    validateVector(item.cameraPosition, `Hotspot "${item.id}" camera position`, formErrors);
    validateVector(item.target, `Hotspot "${item.id}" target`, formErrors);
  });

  const hotspotIds = new Set(form.hotspots.map((item) => item.id));
  form.tourSteps.forEach((item, index) => {
    required(item.title, `Tour step ${index + 1} title`, formErrors);
    validateVector(item.cameraPosition, `Tour step "${item.id}" camera position`, formErrors);
    validateVector(item.target, `Tour step "${item.id}" target`, formErrors);
    if (!Number.isFinite(item.duration) || item.duration <= 0) {
      formErrors.push(`Tour step "${item.id}" duration must be greater than 0.`);
    }
    if (item.hotspotId && !hotspotIds.has(item.hotspotId)) {
      formErrors.push(`Tour step "${item.id}" references missing hotspot "${item.hotspotId}".`);
    }
  });

  validateDefault(form.defaultColorId, form.colors, "Default color", formErrors);
  validateDefault(form.defaultMaterialId, form.materials, "Default material", formErrors);
  return { fieldErrors, formErrors };
}

export function validateCollection(name, value, form) {
  if (!Array.isArray(value)) {
    return { success: false, errors: [`${name} JSON must be an array.`] };
  }
  const candidate = { ...form, [name]: name === "tourSteps" ? normalizeTourOrder(value) : value };
  const { formErrors } = validateProductForm(candidate);
  const errors = formErrors.filter((message) => isCollectionError(name, message));
  return errors.length > 0
    ? { success: false, errors }
    : { success: true, value: candidate[name] };
}

export function normalizeTourOrder(items) {
  return items.map((item, index) => ({ ...item, order: index }));
}

export function moveItem(items, index, direction) {
  const nextIndex = index + direction;
  if (nextIndex < 0 || nextIndex >= items.length) return items;
  const result = [...items];
  [result[index], result[nextIndex]] = [result[nextIndex], result[index]];
  return result;
}

export function createRecord(type, source) {
  const id = `${type}-${globalThis.crypto?.randomUUID?.().slice(0, 8) ?? Date.now()}`;
  if (type === "color") return { id, label: "New color", value: "#ffffff", preserveOriginal: false };
  if (type === "material") return { id, label: "New material", roughness: 0.5, metalness: 0, preserveOriginal: false };
  if (type === "hotspot") {
    return {
      id,
      title: source?.title ? `${source.title} copy` : "New hotspot",
      description: source?.description ?? "",
      markerPosition: [...(source?.markerPosition ?? [0, 1, 0])],
      cameraPosition: [...(source?.cameraPosition ?? [0, 1, 2])],
      target: [...(source?.target ?? [0, 1, 0])],
    };
  }
  return {
    id,
    order: 0,
    hotspotId: null,
    title: "New tour step",
    description: "",
    cameraPosition: [0, 1, 2],
    target: [0, 1, 0],
    duration: 1.2,
  };
}

function pickColor(item) {
  return { id: item.id, label: item.label, value: item.value ?? null, preserveOriginal: Boolean(item.preserveOriginal) };
}
function pickMaterial(item) {
  return { id: item.id, label: item.label, roughness: item.roughness ?? null, metalness: item.metalness ?? null, preserveOriginal: Boolean(item.preserveOriginal) };
}
function pickHotspot(item) {
  return { id: item.id, title: item.title, description: item.description ?? "", markerPosition: [...item.markerPosition], cameraPosition: [...item.cameraPosition], target: [...item.target] };
}
function pickTourStep(item) {
  return { id: item.id, order: item.order, hotspotId: item.hotspotId || null, title: item.title, description: item.description ?? "", cameraPosition: [...item.cameraPosition], target: [...item.target], duration: item.duration };
}
function required(value, label, errors) {
  if (typeof value !== "string" || !value.trim()) errors.push(`${label} is required.`);
}
function validateIds(items, label, errors) {
  const ids = new Set();
  items.forEach((item, index) => {
    if (!item.id?.trim()) errors.push(`${label} ${index + 1} ID is required.`);
    else if (ids.has(item.id)) errors.push(`${label} ID "${item.id}" must be unique.`);
    ids.add(item.id);
  });
}
function validateOptionalUnit(value, label, errors) {
  if (value != null && (!Number.isFinite(value) || value < 0 || value > 1)) errors.push(`${label} must be null or between 0 and 1.`);
}
function validateVector(value, label, errors) {
  if (!Array.isArray(value) || value.length !== 3 || value.some((entry) => !Number.isFinite(entry))) errors.push(`${label} must contain exactly 3 finite numbers.`);
}
function validateDefault(id, items, label, errors) {
  if (id && !items.some((item) => item.id === id)) errors.push(`${label} must reference an existing record.`);
}
function isCollectionError(name, message) {
  const terms = {
    colors: ["Color", "color"],
    materials: ["Material", "material"],
    hotspots: ["Hotspot", "hotspot"],
    tourSteps: ["Tour step", "tour step", "hotspot"],
  }[name];
  return terms.some((term) => message.includes(term));
}
