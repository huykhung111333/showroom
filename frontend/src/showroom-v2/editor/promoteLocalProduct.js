import {
  createUpload,
  uploadAssetFile,
  completeUpload,
  createProductWithConfig,
  loadUploadCapabilities,
} from "../../admin/adminApi.js";
import { PromoteError, promoteAll } from "./promoteLocalProductHelpers.js";

export { PromoteError, promoteAll };

/**
 * Promotes a single local (unuploaded) product to a server-side Product.
 *
 * Steps:
 *   1. Create/resume an Asset upload (MODEL kind)
 *   2. PUT the GLB binary to the presigned URL
 *   3. Complete the Asset (triggers server-side validation)
 *   4. Create a Product linked to the Asset
 *
 * @param {{ id: string, name: string, blob: Blob }} localProduct
 * @param {string} adminApiKey
 * @param {{ previousAssetId?: string, onProgress?: (pct: number) => void, signal?: AbortSignal }} options
 * @returns {Promise<{ productId: string, assetId: string, productName: string }>}
 */
export async function promoteLocalProduct(localProduct, adminApiKey, options = {}) {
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

    const baseName = localProduct.name.replace(/\.glb$/i, "");
    const slugBase = baseName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "import";
    const key = `products/${slugBase}-${crypto.randomUUID()}.glb`;

    const result = await createUpload(
      {
        key,
        kind: "MODEL",
        filename: localProduct.name,
        declaredSizeBytes: localProduct.blob.size,
        declaredContentType: "model/gltf-binary",
      },
      adminApiKey,
    );
    assetId = result.asset.id;
    upload = result.upload;
  }

  // Step 2: PUT the binary (skip if upload slot was already consumed on a previous attempt)
  if (upload) {
    await uploadAssetFile(upload, localProduct.blob, { onProgress, signal });
  }

  // Step 3: complete the Asset
  const asset = await completeUpload(assetId, adminApiKey);
  if (asset.status !== "READY") {
    throw new PromoteError(
      "ASSET_NOT_READY",
      `Asset validation failed (status: ${asset.status}). The file may be malformed.`,
      { assetId },
    );
  }

  // Step 4: create a Product
  const productName = localProduct.name.replace(/\.glb$/i, "");
  const product = await createProductWithConfig(
    { name: productName, modelAssetId: assetId },
    adminApiKey,
  );

  return { productId: product.id, assetId, productName };
}

/**
 * Promote all local products with concurrency 2, using the real API.
 */
export function promoteAllWithApiKey(items, adminApiKey, options = {}) {
  return promoteAll(
    items,
    (item, signal) => promoteLocalProduct(item.localProduct, adminApiKey, {
      previousAssetId: item.previousAssetId,
      onProgress: item.onProgress,
      signal,
    }),
    options,
  );
}
