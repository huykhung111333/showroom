function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function filenameStem(value) {
  const filename = text(value).split("/").filter(Boolean).at(-1) ?? "";
  const extension = filename.lastIndexOf(".");
  const stem = extension > 0 ? filename.slice(0, extension) : filename;
  return stem
    .replace(/-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i, "")
    .replace(/-[a-f0-9]{32,}$/i, "")
    .trim() || "Tài nguyên";
}

export function assetDisplayName(asset) {
  return text(asset?.metadata?.name) || filenameStem(asset?.key);
}

export function previewDisplayName(sourceAsset) {
  return `Xem trước — ${assetDisplayName(sourceAsset)}`;
}

export function missingAssetDisplayName(asset) {
  const uploadName = text(asset?.uploadSession?.name) || text(asset?.uploadSession?.filename);
  if (uploadName) return filenameStem(uploadName);
  const source = asset?.previewOutputJobs?.[0]?.sourceAsset;
  if (source) return previewDisplayName(source);
  const showroomName = text(asset?.showroomPreviewOutputJobs?.[0]?.showroom?.name);
  if (showroomName) return `Xem trước showroom — ${showroomName}`;
  const productName = text(asset?.modelProducts?.[0]?.name);
  if (productName) return `Mô hình — ${productName}`;
  const environmentName = text(asset?.hdrEnvironments?.[0]?.name);
  if (environmentName) return `HDR — ${environmentName}`;
  return filenameStem(asset?.key);
}
