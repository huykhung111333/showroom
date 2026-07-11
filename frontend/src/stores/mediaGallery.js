export function createGalleryImageId() {
  const value = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
  return `gallery-${String(value).slice(0, 12)}`;
}

export function normalizeGallery(items) {
  const seenAssets = new Set();
  const source = Array.isArray(items) ? items : [];
  const normalized = [];

  for (const item of source) {
    const next = normalizeGalleryItem(item, normalized.length);
    if (!next.assetId && !next.key && !next.url) continue;
    const dedupeKey = next.assetId || next.key || next.url;
    if (dedupeKey && seenAssets.has(dedupeKey)) continue;
    if (dedupeKey) seenAssets.add(dedupeKey);
    normalized.push(next);
  }

  return normalized.map((item, index) => ({ ...item, sortOrder: index }));
}

export function createGalleryItemFromAsset(asset, fallbackIndex = 0) {
  return normalizeGalleryItem({
    id: createGalleryImageId(),
    assetId: asset?.id ?? null,
    key: asset?.key ?? null,
    url: asset?.publicUrl ?? asset?.url ?? null,
    title: prettyAssetTitle(asset),
    description: asset?.metadata?.description ?? "",
    altText: asset?.metadata?.name ?? "",
    sortOrder: fallbackIndex,
  }, fallbackIndex);
}

// Derives a readable name from a storage key, e.g.
// "public/previews/models/abc123-thumb.png" -> "abc123-thumb".
export function filenameFromKey(key) {
  if (!key) return "";
  const base = String(key).split("/").pop() || "";
  return base.replace(/\.[a-z0-9]+$/i, "");
}

// Some backend-generated assets (e.g. auto-generated model previews) end up
// with metadata.name equal to their raw storage key/path — never a name an
// operator typed. Detect that so it doesn't leak into public-facing titles.
function looksLikeStorageKey(value, key) {
  if (!value) return false;
  if (key && value === key) return true;
  return value.includes("/") && !value.includes(" ");
}

export function prettyAssetTitle(asset) {
  const name = asset?.metadata?.name ?? asset?.metadata?.upload?.filename ?? "";
  if (name && !looksLikeStorageKey(name, asset?.key)) return name;
  return filenameFromKey(asset?.key);
}

// Display-time guard for gallery items whose title was already saved as a raw
// storage key before this sanitization existed — show the empty-state
// placeholder instead of the path, without silently rewriting saved data.
export function displayGalleryTitle(item) {
  return looksLikeStorageKey(item?.title, item?.key) ? "" : (item?.title ?? "");
}

export function upsertGalleryAsset(items, asset) {
  const current = normalizeGallery(items);
  if (!asset?.id && !asset?.key) return current;
  const existingIndex = current.findIndex((item) =>
    (asset.id && item.assetId === asset.id) || (asset.key && item.key === asset.key)
  );
  const item = createGalleryItemFromAsset(asset, existingIndex >= 0 ? existingIndex : current.length);
  if (existingIndex >= 0) {
    return normalizeGallery(current.map((entry, index) => index === existingIndex ? { ...entry, ...item, id: entry.id } : entry));
  }
  return normalizeGallery([...current, item]);
}

export function updateGalleryItem(items, id, patch) {
  return normalizeGallery((Array.isArray(items) ? items : []).map((item) =>
    item?.id === id ? { ...item, ...pickGalleryPatch(patch) } : item
  ));
}

export function removeGalleryItem(items, id) {
  return normalizeGallery((Array.isArray(items) ? items : []).filter((item) => item?.id !== id));
}

export function reorderGallery(items, fromIndex, toIndex) {
  const current = normalizeGallery(items);
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= current.length ||
    toIndex >= current.length
  ) {
    return current;
  }
  const next = [...current];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return normalizeGallery(next);
}

function normalizeGalleryItem(item, fallbackIndex) {
  const source = item && typeof item === "object" ? item : {};
  const key = optionalString(source.key);
  const url = optionalString(source.url ?? source.publicUrl ?? source.thumbnailUrl);
  return {
    id: optionalString(source.id) || createGalleryImageId(),
    assetId: optionalString(source.assetId ?? source.imageAssetId),
    key,
    url,
    title: optionalString(source.title ?? source.label ?? source.name),
    description: optionalString(source.description),
    altText: optionalString(source.altText ?? source.alt),
    sortOrder: Number.isInteger(source.sortOrder) ? source.sortOrder : fallbackIndex,
  };
}

function pickGalleryPatch(patch) {
  const source = patch && typeof patch === "object" ? patch : {};
  const next = {};
  for (const key of ["title", "description", "altText"]) {
    if (source[key] !== undefined) next[key] = optionalString(source[key]);
  }
  return next;
}

function optionalString(value) {
  if (value == null) return "";
  return String(value);
}
