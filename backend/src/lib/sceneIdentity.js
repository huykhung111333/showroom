function normalizedId(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function getStableSceneId(item, idKeys = ["id"]) {
  for (const key of idKeys) {
    const id = normalizedId(item?.[key]);
    if (id) return { id, key };
  }
  return { id: null, key: idKeys[0] ?? "id" };
}

export function validateSceneCollectionIds(
  items,
  {
    path,
    label,
    codePrefix,
    idKeys = ["id"],
  },
) {
  const issues = [];
  const firstIndexById = new Map();

  (Array.isArray(items) ? items : []).forEach((item, index) => {
    const { id, key } = getStableSceneId(item, idKeys);
    const field = `${path}[${index}].${key}`;
    if (!id) {
      issues.push({
        code: `${codePrefix}_MISSING_ID`,
        field,
        message: `${label} ${index + 1} must have a stable ID`,
      });
      return;
    }

    const firstIndex = firstIndexById.get(id);
    if (firstIndex !== undefined) {
      issues.push({
        code: `${codePrefix}_DUPLICATE_ID`,
        field,
        message: `${label} ${index + 1} duplicates the ID of ${label.toLowerCase()} ${firstIndex + 1}`,
      });
      return;
    }
    firstIndexById.set(id, index);
  });

  return issues;
}
