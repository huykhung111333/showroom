export function mergeProductModelAssetPages(firstPage, currentModelPage) {
  const seen = new Set();
  return [...(firstPage ?? []), ...(currentModelPage ?? [])].filter((asset) => {
    if (!asset?.id || seen.has(asset.id)) return false;
    seen.add(asset.id);
    return true;
  });
}
