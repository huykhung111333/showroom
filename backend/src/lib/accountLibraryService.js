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

function descriptorFor(targetType, client) {
  if (targetType === "PRODUCT") {
    return {
      label: "Product",
      idField: "productId",
      compoundKey: "userId_productId",
      relationField: "product",
      favoriteDelegate: client.productFavorite,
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
