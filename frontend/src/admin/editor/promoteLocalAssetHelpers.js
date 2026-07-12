// Typed error carrying enough context (assetId) to make a failed promotion
// resumable — a retry that already got as far as creating/uploading the Asset
// can skip straight to completeUpload instead of re-uploading from scratch.
export class PromoteError extends Error {
  constructor(code, message, context = {}) {
    super(message);
    this.name = "PromoteError";
    this.code = code;
    this.context = context;
  }
}

/**
 * Promote up to `concurrency` local assets in parallel, collecting results.
 * Each item: { localAsset, previousAssetId?, onProgress? }
 * `promoteFn` is the single-item saga (injected for testability).
 *
 * Never rejects — a failing item lands in its own result slot instead of
 * aborting the whole batch, so partial success/failure can be reported.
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
            results[index] = { localId: item.localAsset.id, result };
          })
          .catch((error) => {
            results[index] = {
              localId: item.localAsset.id,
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
