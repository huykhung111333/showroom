import { ApiError } from "../middleware/errors.js";

const PUBLIC_TARGET_WHERE = Object.freeze({ status: "PUBLISHED", deletedAt: null });
const TARGET_SELECT = Object.freeze({
  id: true,
  name: true,
  slug: true,
  description: true,
});

export async function listFavorites(userId, { targetType, limit, offset }, client) {
  const requested = offset + limit;
  const types = targetType ? [targetType] : ["PRODUCT", "SHOWROOM"];
  const results = await Promise.all(types.map((type) => listType(type, userId, requested, client)));
  const rows = results.flatMap((result) => result.rows).sort(compareFavorites);
  return {
    data: rows.slice(offset, requested).map(serializeFavorite),
    pagination: {
      limit,
      offset,
      total: results.reduce((sum, result) => sum + result.total, 0),
    },
  };
}

export async function addFavorite(userId, targetType, targetId, client) {
  const descriptor = descriptorFor(targetType, client);
  const target = await descriptor.targetDelegate.findFirst({
    where: { id: targetId, ...PUBLIC_TARGET_WHERE },
    select: { id: true },
  });
  if (!target) throw new ApiError(404, `${descriptor.label} not found`);

  await descriptor.favoriteDelegate.upsert({
    where: { [descriptor.compoundKey]: { userId, [descriptor.idField]: targetId } },
    create: { userId, [descriptor.idField]: targetId },
    update: {},
  });
}

export async function removeFavorite(userId, targetType, targetId, client) {
  const descriptor = descriptorFor(targetType, client);
  await descriptor.favoriteDelegate.deleteMany({
    where: { userId, [descriptor.idField]: targetId },
  });
}

export async function listRecentlyViewed(userId, { targetType, limit, offset }, client) {
  const requested = offset + limit;
  const types = targetType ? [targetType] : ["PRODUCT", "SHOWROOM"];
  const results = await Promise.all(types.map((type) => listHistoryType(type, userId, requested, client)));
  const rows = results.flatMap((result) => result.rows).sort(compareHistory);
  return {
    data: rows.slice(offset, requested).map(serializeHistory),
    pagination: {
      limit,
      offset,
      total: results.reduce((sum, result) => sum + result.total, 0),
    },
  };
}

export async function recordRecentlyViewed(userId, targetType, targetId, client) {
  await client.$transaction(async (tx) => {
    const [profile] = await tx.$queryRaw`
      SELECT "isHistoryEnabled"
      FROM "UserProfile"
      WHERE "userId" = ${userId}
      FOR UPDATE
    `;
    if (profile?.isHistoryEnabled !== true) return;

    const descriptor = descriptorFor(targetType, tx);
    const target = await descriptor.targetDelegate.findFirst({
      where: { id: targetId, ...PUBLIC_TARGET_WHERE },
      select: { id: true },
    });
    if (!target) throw new ApiError(404, `${descriptor.label} not found`);

    const now = new Date();
    await descriptor.historyDelegate.upsert({
      where: { [descriptor.compoundKey]: { userId, [descriptor.idField]: targetId } },
      create: {
        userId,
        [descriptor.idField]: targetId,
        lastViewedAt: now,
        viewCount: 1,
      },
      update: {
        lastViewedAt: now,
        viewCount: { increment: 1 },
      },
    });
  });
}

export async function clearRecentlyViewed(userId, client) {
  await client.$transaction([
    client.productViewHistory.deleteMany({ where: { userId } }),
    client.showroomViewHistory.deleteMany({ where: { userId } }),
  ]);
}

async function listType(targetType, userId, take, client) {
  const descriptor = descriptorFor(targetType, client);
  const where = {
    userId,
    [descriptor.relationField]: PUBLIC_TARGET_WHERE,
  };
  const [rows, total] = await Promise.all([
    descriptor.favoriteDelegate.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { [descriptor.idField]: "asc" }],
      take,
      select: {
        [descriptor.idField]: true,
        createdAt: true,
        [descriptor.relationField]: { select: TARGET_SELECT },
      },
    }),
    descriptor.favoriteDelegate.count({ where }),
  ]);
  return {
    total,
    rows: rows.map((row) => ({
      targetType,
      targetId: row[descriptor.idField],
      target: row[descriptor.relationField],
      createdAt: row.createdAt,
    })),
  };
}

async function listHistoryType(targetType, userId, take, client) {
  const descriptor = descriptorFor(targetType, client);
  const where = {
    userId,
    [descriptor.relationField]: PUBLIC_TARGET_WHERE,
  };
  const [rows, total] = await Promise.all([
    descriptor.historyDelegate.findMany({
      where,
      orderBy: [{ lastViewedAt: "desc" }, { [descriptor.idField]: "asc" }],
      take,
      select: {
        [descriptor.idField]: true,
        lastViewedAt: true,
        viewCount: true,
        [descriptor.relationField]: { select: TARGET_SELECT },
      },
    }),
    descriptor.historyDelegate.count({ where }),
  ]);
  return {
    total,
    rows: rows.map((row) => ({
      targetType,
      targetId: row[descriptor.idField],
      target: row[descriptor.relationField],
      lastViewedAt: row.lastViewedAt,
      viewCount: row.viewCount,
    })),
  };
}

function descriptorFor(targetType, client) {
  if (targetType === "PRODUCT") {
    return {
      label: "Product",
      idField: "productId",
      compoundKey: "userId_productId",
      relationField: "product",
      favoriteDelegate: client.productFavorite,
      historyDelegate: client.productViewHistory,
      targetDelegate: client.product,
    };
  }
  if (targetType === "SHOWROOM") {
    return {
      label: "Showroom",
      idField: "showroomId",
      compoundKey: "userId_showroomId",
      relationField: "showroom",
      favoriteDelegate: client.showroomFavorite,
      historyDelegate: client.showroomViewHistory,
      targetDelegate: client.showroom,
    };
  }
  throw new ApiError(400, "Unsupported favorite target type");
}

function compareFavorites(left, right) {
  const createdOrder = right.createdAt.getTime() - left.createdAt.getTime();
  if (createdOrder) return createdOrder;
  const idOrder = left.targetId.localeCompare(right.targetId);
  return idOrder || left.targetType.localeCompare(right.targetType);
}

function serializeFavorite(row) {
  return {
    targetType: row.targetType,
    targetId: row.targetId,
    createdAt: row.createdAt,
    target: {
      id: row.target.id,
      name: row.target.name,
      slug: row.target.slug,
      description: row.target.description,
    },
  };
}

function compareHistory(left, right) {
  const viewedOrder = right.lastViewedAt.getTime() - left.lastViewedAt.getTime();
  if (viewedOrder) return viewedOrder;
  const idOrder = left.targetId.localeCompare(right.targetId);
  return idOrder || left.targetType.localeCompare(right.targetType);
}

function serializeHistory(row) {
  return {
    targetType: row.targetType,
    targetId: row.targetId,
    lastViewedAt: row.lastViewedAt,
    viewCount: row.viewCount,
    target: {
      id: row.target.id,
      name: row.target.name,
      slug: row.target.slug,
      description: row.target.description,
    },
  };
}
