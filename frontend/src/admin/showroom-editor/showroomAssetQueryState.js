export function mergeShowroomAssetPages(current, incoming) {
  const byId = new Map(current.map((asset) => [asset.id, asset]));
  for (const asset of incoming) byId.set(asset.id, asset);
  return [...byId.values()];
}

export function showroomAssetPageHasMore(page) {
  return Boolean(page) && page.items.length < page.total;
}
