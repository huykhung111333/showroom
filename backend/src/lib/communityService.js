import { ApiError } from "../middleware/errors.js";

const CONTENT = Object.freeze({
  PRODUCT_REVIEW: {
    delegate: "productReview",
    targetDelegate: "product",
    targetField: "productId",
    targetLabel: "Product",
    publicStatus: "PUBLISHED",
  },
  SHOWROOM_COMMENT: {
    delegate: "showroomComment",
    targetDelegate: "showroom",
    targetField: "showroomId",
    targetLabel: "Showroom",
    publicStatus: "PUBLISHED",
  },
});

const publicSelect = {
  id: true,
  body: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { displayName: true } },
};

const ownSelect = {
  id: true,
  body: true,
  status: true,
  moderationReason: true,
  createdAt: true,
  updatedAt: true,
};

export async function listPublicCommunityContent(type, targetId, query, client) {
  const descriptor = descriptorFor(type);
  await requirePublishedTarget(descriptor, targetId, client);
  const cursor = query.cursor ? decodeCursor(query.cursor) : null;
  const rows = await client[descriptor.delegate].findMany({
    where: {
      [descriptor.targetField]: targetId,
      status: descriptor.publicStatus,
      ...(cursor ? {
        OR: [
          { createdAt: { lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, id: { lt: cursor.id } },
        ],
      } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: query.limit + 1,
    select: type === "PRODUCT_REVIEW" ? { ...publicSelect, rating: true } : publicSelect,
  });
  const hasMore = rows.length > query.limit;
  const data = hasMore ? rows.slice(0, query.limit) : rows;
  return {
    data: data.map((row) => serializePublicContent(type, row)),
    nextCursor: hasMore ? encodeCursor(data.at(-1)) : null,
  };
}

export async function createCommunityContent(type, actorUserId, targetId, input, client) {
  const descriptor = descriptorFor(type);
  await Promise.all([
    requireVerifiedCustomer(actorUserId, client),
    requirePublishedTarget(descriptor, targetId, client),
  ]);
  try {
    const row = await client[descriptor.delegate].create({
      data: {
        userId: actorUserId,
        [descriptor.targetField]: targetId,
        body: input.body,
        ...(type === "PRODUCT_REVIEW" ? { rating: input.rating } : {}),
      },
      select: type === "PRODUCT_REVIEW" ? { ...publicSelect, rating: true } : publicSelect,
    });
    return serializePublicContent(type, row);
  } catch (error) {
    if (error?.code === "P2002" && type === "PRODUCT_REVIEW") {
      throw new ApiError(409, "A review already exists for this Product");
    }
    throw error;
  }
}

export async function listOwnCommunityContent(type, actorUserId, query, client) {
  const descriptor = descriptorFor(type);
  const where = {
    userId: actorUserId,
    status: { not: "DELETED_BY_AUTHOR" },
  };
  const select = {
    ...ownSelect,
    [descriptor.targetField]: true,
    ...(type === "PRODUCT_REVIEW" ? { rating: true } : {}),
  };
  const [rows, total] = await Promise.all([
    client[descriptor.delegate].findMany({
      where,
      select,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: query.limit,
      skip: query.offset,
    }),
    client[descriptor.delegate].count({ where }),
  ]);
  return {
    data: rows.map((row) => ({
      id: row.id,
      targetId: row[descriptor.targetField],
      ...(type === "PRODUCT_REVIEW" ? { rating: row.rating } : {}),
      body: row.body,
      status: row.status,
      moderationReason: row.moderationReason,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
    total,
    limit: query.limit,
    offset: query.offset,
  };
}

export async function updateOwnCommunityContent(type, actorUserId, id, input, client) {
  const descriptor = descriptorFor(type);
  await requireVerifiedCustomer(actorUserId, client);
  const existing = await client[descriptor.delegate].findFirst({
    where: { id, userId: actorUserId, status: { not: "DELETED_BY_AUTHOR" } },
    select: { id: true },
  });
  if (!existing) throw new ApiError(404, `${contentLabel(type)} not found`);
  const row = await client[descriptor.delegate].update({
    where: { id },
    data: { body: input.body },
    select: type === "PRODUCT_REVIEW" ? { ...publicSelect, rating: true } : publicSelect,
  });
  return serializePublicContent(type, row);
}

export async function deleteOwnCommunityContent(type, actorUserId, id, client) {
  const descriptor = descriptorFor(type);
  await requireVerifiedCustomer(actorUserId, client);
  const result = await client[descriptor.delegate].updateMany({
    where: { id, userId: actorUserId, status: { not: "DELETED_BY_AUTHOR" } },
    data: {
      body: "",
      status: "DELETED_BY_AUTHOR",
      ...(type === "PRODUCT_REVIEW" ? { rating: null } : {}),
    },
  });
  if (result.count !== 1) throw new ApiError(404, `${contentLabel(type)} not found`);
}

export async function createCommunityReport(type, reporterUserId, targetId, input, client) {
  const descriptor = descriptorFor(type);
  await requireVerifiedCustomer(reporterUserId, client);
  const content = await client[descriptor.delegate].findFirst({
    where: {
      id: targetId,
      status: "PUBLISHED",
      [descriptor.targetDelegate]: { is: { status: "PUBLISHED" } },
    },
    select: { id: true },
  });
  if (!content) throw new ApiError(404, `${contentLabel(type)} not found`);
  try {
    await client.contentReport.create({
      data: { reporterUserId, targetType: type, targetId, reason: input.reason },
    });
  } catch (error) {
    if (error?.code === "P2002") throw new ApiError(409, "You have already reported this content");
    throw error;
  }
}

export async function moderateCommunityContent(type, moderatorUserId, id, input, client) {
  const descriptor = descriptorFor(type);
  const existing = await client[descriptor.delegate].findFirst({
    where: { id, status: { not: "DELETED_BY_AUTHOR" } },
    select: { id: true },
  });
  if (!existing) throw new ApiError(404, `${contentLabel(type)} not found`);
  return client[descriptor.delegate].update({
    where: { id },
    data: {
      status: input.status,
      moderationReason: input.reason,
      moderatedAt: new Date(),
      moderatedByUserId: moderatorUserId,
    },
    select: {
      id: true,
      status: true,
      moderationReason: true,
      moderatedByUserId: true,
      moderatedAt: true,
    },
  });
}

function descriptorFor(type) {
  const descriptor = CONTENT[type];
  if (!descriptor) throw new TypeError(`Unknown community content type: ${type}`);
  return descriptor;
}

async function requirePublishedTarget(descriptor, targetId, client) {
  const target = await client[descriptor.targetDelegate].findFirst({
    where: { id: targetId, status: "PUBLISHED" },
    select: { id: true },
  });
  if (!target) throw new ApiError(404, `${descriptor.targetLabel} not found`);
}

async function requireVerifiedCustomer(userId, client) {
  const user = await client.user.findFirst({
    where: {
      id: userId,
      accountType: "CUSTOMER",
      status: "ACTIVE",
      emailVerifiedAt: { not: null },
    },
    select: { id: true },
  });
  if (!user) throw new ApiError(403, "Email verification required");
}

function serializePublicContent(type, row) {
  return {
    id: row.id,
    displayName: row.user.displayName,
    ...(type === "PRODUCT_REVIEW" ? { rating: row.rating } : {}),
    body: row.body,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function encodeCursor(row) {
  return Buffer.from(JSON.stringify({ createdAt: row.createdAt.toISOString(), id: row.id })).toString("base64url");
}

function decodeCursor(value) {
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!parsed || typeof parsed.id !== "string" || typeof parsed.createdAt !== "string") throw new Error();
    const createdAt = new Date(parsed.createdAt);
    if (Number.isNaN(createdAt.getTime())) throw new Error();
    return { id: parsed.id, createdAt };
  } catch {
    throw new ApiError(400, "Invalid community cursor");
  }
}

function contentLabel(type) {
  return type === "PRODUCT_REVIEW" ? "Review" : "Comment";
}
