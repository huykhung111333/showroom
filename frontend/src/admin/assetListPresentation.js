export function getAssetDisplayParts(asset) {
  const key = typeof asset?.key === "string" ? asset.key : "";
  const metadataName = typeof asset?.metadata?.name === "string" ? asset.metadata.name.trim() : "";
  const filename = key.split("/").filter(Boolean).at(-1) || key || "-";

  return {
    name: metadataName || filename,
    path: key || "-",
  };
}
