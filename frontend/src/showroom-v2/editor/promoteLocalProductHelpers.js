export class PromoteError extends Error {
  constructor(code, message, context = {}) {
    super(message);
    this.name = "PromoteError";
    this.code = code;
    this.context = context;
  }
}

/**
 * Promote up to `concurrency` local products in parallel, collecting results.
 * Each item: { localProduct, previousAssetId?, onProgress? }
 * `promoteFn` is the single-item saga (injected for testability).
 *
 * @returns {Promise<Array<{ localId, result?, error?, assetId? }>>}
 */
export async function promoteAll(items, promoteFn, { concurrency = 2, signal } = {}) {
  if (items.length === 0) return [];

  const results = new Array(items.length).fill(null);
  const queue = [...items.entries()];
  let active = 0;

  return new Promise((resolve) => {
    function next() {
      while (active < concurrency && queue.length > 0) {
        const [index, item] = queue.shift();
        active++;
        promoteFn(item, signal)
          .then((result) => {
            results[index] = { localId: item.localProduct.id, result };
          })
          .catch((error) => {
            results[index] = {
              localId: item.localProduct.id,
              error,
              assetId: error instanceof PromoteError ? error.context?.assetId : undefined,
            };
          })
          .finally(() => {
            active--;
            if (queue.length > 0) next();
            else if (active === 0) resolve(results);
          });
      }
      if (queue.length === 0 && active === 0) resolve(results);
    }
    next();
  });
}
