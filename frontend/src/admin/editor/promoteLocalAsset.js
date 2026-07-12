import { completeUpload, createUpload, loadUploadCapabilities, uploadAssetFile } from "../adminApi";
import { buildAssetStorageKey } from "../assetUploadHelpers";
import { PromoteError, promoteAll } from "./promoteLocalAssetHelpers";

export { PromoteError, promoteAll };

/**
 * Promotes a single local (unuploaded) captured image to a server-side Asset.
 *
 * Steps:
 *   1. Create/resume an Asset upload (IMAGE kind)
 *   2. PUT the PNG blob to the presigned URL
 *   3. Complete the Asset (triggers server-side validation)
 *
 * Unlike the old local-GLB promotion saga this has no step 4 — the promoted
 * Asset itself is the payload the caller wants (there's no separate domain
 * object, like a Product, to create on top of it).
 *
 * @param {{ id: string, name: string, blob: Blob }} localAsset
 * @param {string} adminApiKey
 * @param {{ previousAssetId?: string, onProgress?: (pct: number) => void, signal?: AbortSignal }} options
 * @returns {Promise<object>} the completed, READY Asset
 */
export async function promoteLocalAsset(localAsset, adminApiKey, options = {}) {
  const { previousAssetId, onProgress, signal } = options;

  // Step 1: upload Asset (skip createUpload on retry if we already have an assetId)
  let assetId = previousAssetId ?? null;
  let upload = null;

  if (!assetId) {
    const capabilities = await loadUploadCapabilities(adminApiKey, { signal });
    if (!capabilities.directUpload) {
      throw new PromoteError(
        "UPLOAD_UNAVAILABLE",
        `Cannot upload: ${capabilities.directUploadReason ?? "direct upload not available"}`,
      );
    }

    const result = await createUpload(
      {
        key: buildAssetStorageKey("IMAGE", localAsset.name),
        kind: "IMAGE",
        filename: localAsset.name,
        declaredSizeBytes: localAsset.blob.size,
        declaredContentType: "image/png",
        name: localAsset.name,
      },
      adminApiKey,
    );
    assetId = result.asset.id;
    upload = result.upload;
  }

  // Step 2: PUT the blob (skip if the upload slot was already consumed on a previous attempt)
  if (upload) {
    await uploadAssetFile(upload, localAsset.blob, { onProgress, signal });
  }

  // Step 3: complete the Asset
  const asset = await completeUpload(assetId, adminApiKey);
  if (asset.status !== "READY" || asset.kind !== "IMAGE") {
    throw new PromoteError(
      "ASSET_NOT_READY",
      `Asset validation failed (status: ${asset.status}).`,
      { assetId },
    );
  }

  return asset;
}

/**
 * Promote all local captures with concurrency 2, using the real API.
 */
export function promoteAllWithApiKey(items, adminApiKey, options = {}) {
  return promoteAll(
    items,
    (item, signal) => promoteLocalAsset(item.localAsset, adminApiKey, {
      previousAssetId: item.previousAssetId,
      onProgress: item.onProgress,
      signal,
    }),
    options,
  );
}
