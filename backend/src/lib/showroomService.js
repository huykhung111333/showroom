import prisma from "./prisma.js";
import { storageProvider } from "./storageProvider.js";

// Include shape dùng cho admin (full detail)
export const showroomAdminInclude = {
  roomTemplate: {
    select: { id: true, name: true, isBuiltIn: true, modelAssetId: true },
  },
  thumbnailAsset: { select: { id: true, key: true, status: true } },
  products: {
    include: {
      product: {
        select: {
          id: true,
          name: true,
          status: true,
          modelUrl: true,
          modelAssetId: true,
          modelAsset: { select: { id: true, key: true, status: true } },
          colors: { select: { id: true, label: true } },
          materials: { select: { id: true, label: true } },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  },
  draft: { select: { id: true, previewToken: true, previewTokenExpiresAt: true, updatedAt: true, snapshot: true } },
};

// Include shape dùng cho public viewer (chỉ PUBLISHED products)
export const showroomPublicInclude = {
  roomTemplate: {
    select: {
      id: true,
      name: true,
      isBuiltIn: true,
      modelAsset: { select: { id: true, key: true, status: true } },
    },
  },
  thumbnailAsset: { select: { id: true, key: true } },
  products: {
    where: { product: { status: "PUBLISHED" } },
    include: {
      product: {
        select: {
          id: true,
          name: true,
          modelUrl: true,
          modelAsset: { select: { id: true, key: true, status: true } },
          defaultColorId: true,
          defaultMaterialId: true,
        },
      },
    },
    orderBy: { createdAt: "asc" },
  },
};

export function serializeShowroom(showroom, req) {
  const base = { ...showroom };

  // Resolve thumbnail URL
  if (showroom.thumbnailAsset?.key) {
    base.thumbnailUrl = storageProvider.resolvePublicUrl(showroom.thumbnailAsset.key, req);
  } else {
    base.thumbnailUrl = null;
  }

  // Resolve product model URLs within placements
  if (Array.isArray(showroom.products)) {
    base.products = showroom.products.map((placement) => {
      const modelKey = placement.product.modelAsset?.key ?? placement.product.modelUrl;
      return {
        ...placement,
        product: {
          ...placement.product,
          resolvedModelUrl: modelKey
            ? storageProvider.resolvePublicUrl(modelKey, req)
            : null,
        },
      };
    });
  }

  return base;
}
