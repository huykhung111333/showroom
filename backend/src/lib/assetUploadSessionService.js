import { createHash, randomUUID } from "node:crypto";
import prisma from "./prisma.js";
import { assetReferenceInclude, inspectAssetCandidate, serializeAsset } from "./assetService.js";
import { enqueuePrimaryPreviewJob, PREVIEWABLE_ASSET_KINDS } from "./assetPreviewService.js";
import { validateUploadDeclaration } from "./assetRules.js";
import { storageConfig, storageProvider } from "./storageProvider.js";
import { canAccessResource } from "./authz.js";
import { ApiError } from "../middleware/errors.js";
import { MissingStorageObjectError } from "./storageErrors.js";
import { withAssetPresignLease } from "./assetCleanupMaintenance.js";
import {
  computeUploadSessionCleanupDeadline,
  UPLOAD_CAPABILITY_GRACE_MS,
} from "./assetUploadSessionSweeper.js";

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const VALIDATING_STALE_MS = 15 * 60 * 1000;

export async function createAssetUploadSession(req, input, {
  client = prisma,
  storage = storageProvider,
  now = () => new Date(),
} = {}) {
  assertDirectUpload(storage);
  return withAssetPresignLease(client, {
    scope: "ASSET_UPLOAD_SESSION",
    maxTtlSeconds: storageConfig.presignedUploadTtlSeconds,
    now,
  }, () => createAssetUploadSessionWithin(req, input, {
    client,
    storage,
    now,
  }));
}

async function createAssetUploadSessionWithin(req, input, { client, storage, now }) {
  const requestedKey = storage.validateKey(input.key);
  validateUploadDeclaration({
    ...input,
    key: requestedKey,
    maxSizeBytes: storageConfig.maxBytesByKind[input.kind],
  });

  const scopeKey = uploadScopeKey(req.actor);
  const requestHash = hashUploadRequest({ ...input, key: requestedKey });
  let session = await client.assetUploadSession.findUnique({
    where: { scopeKey_idempotencyKey: { scopeKey, idempotencyKey: input.idempotencyKey } },
    include: { asset: { include: assetReferenceInclude } },
  });
  if (session && session.requestHash !== requestHash) {
    throw new ApiError(409, "Idempotency key was already used with different upload data");
  }

  if (!session) {
    const id = randomUUID();
    const finalKey = uniquifyKey(requestedKey);
    const stagingKey = `uploads/sessions/${id}/${finalKey}`;
    try {
      session = await client.assetUploadSession.create({
        data: {
          id,
          scopeKey,
          idempotencyKey: input.idempotencyKey,
          requestHash,
          organizationId: req.actor?.organizationId ?? null,
          createdByUserId: req.actor?.userId ?? null,
          finalKey,
          stagingKey,
          kind: input.kind,
          filename: input.filename,
          declaredSizeBytes: BigInt(input.declaredSizeBytes),
          declaredContentType: input.declaredContentType,
          name: input.name ?? null,
          description: input.description ?? null,
          tags: input.tags ?? null,
          expiresAt: new Date(now().getTime() + SESSION_TTL_MS),
        },
        include: { asset: { include: assetReferenceInclude } },
      });
    } catch (error) {
      if (error?.code !== "P2002") throw error;
      session = await client.assetUploadSession.findUniqueOrThrow({
        where: { scopeKey_idempotencyKey: { scopeKey, idempotencyKey: input.idempotencyKey } },
        include: { asset: { include: assetReferenceInclude } },
      });
      if (session.requestHash !== requestHash) {
        throw new ApiError(409, "Idempotency key was already used with different upload data");
      }
    }
  }

  assertSessionAccess(req, session);
  if (session.status === "COMPLETED") return ensureCompletedSessionPreview(req, session, client);
  if (session.status === "VALIDATING") {
    throw new ApiError(409, "Upload session is already being completed");
  }
  if (["FAILED", "CANCELLED", "EXPIRED"].includes(session.status)) {
    throw new ApiError(409, `Upload session is ${session.status.toLowerCase()}`);
  }

  const issuedAt = now();
  const requestedExpiresIn = storageConfig.presignedUploadTtlSeconds;
  const capability = await reserveUploadCapability(
    client,
    session.id,
    issuedAt,
    requestedExpiresIn,
  );
  if (!capability) {
    session = await client.assetUploadSession.findUniqueOrThrow({
      where: { id: session.id },
      include: { asset: { include: assetReferenceInclude } },
    });
    if (session.status === "COMPLETED") return ensureCompletedSessionPreview(req, session, client);
    throw new ApiError(409, "Upload session cannot issue another upload capability");
  }
  try {
    const upload = await storage.createPresignedUpload({
      key: session.stagingKey,
      contentType: session.declaredContentType,
      expiresIn: requestedExpiresIn,
    });
    if (!Number.isInteger(upload.expiresIn) || upload.expiresIn < 1 || upload.expiresIn > requestedExpiresIn) {
      const error = new Error("Storage provider returned an invalid upload capability expiry");
      error.code = "UPLOAD_CAPABILITY_EXPIRY_INVALID";
      throw error;
    }
    const signedAt = now();
    await markUploadCapabilityIssued(
      client,
      capability,
      signedAt,
      requestedExpiresIn,
    );
    session = await client.assetUploadSession.findUniqueOrThrow({
      where: { id: session.id },
      include: { asset: { include: assetReferenceInclude } },
    });
    if (session.status === "COMPLETED") return ensureCompletedSessionPreview(req, session, client);
    if (session.status !== "UPLOADING") {
      throw new ApiError(409, `Upload session is ${session.status.toLowerCase()}`);
    }
    return serializeSession(req, session, { ...upload, generation: capability.generation });
  } catch (error) {
    await client.assetUploadCapability.update({
      where: { id: capability.id },
      data: { lastErrorCode: safeErrorCode(error, "UPLOAD_CAPABILITY_ISSUE_FAILED") },
    }).catch(() => {});
    await client.assetUploadSession.updateMany({
      where: {
        id: session.id,
        status: "UPLOADING",
        capabilityGeneration: capability.generation,
      },
      data: capability.generation === 1
        ? { status: "PENDING", lastErrorCode: "UPLOAD_CAPABILITY_ISSUE_FAILED" }
        : { lastErrorCode: "UPLOAD_CAPABILITY_ISSUE_FAILED" },
    }).catch(() => {});
    throw error;
  }
}

export async function completeAssetUploadSession(req, sessionId, {
  client = prisma,
  storage = storageProvider,
  now = () => new Date(),
} = {}) {
  assertDirectUpload(storage);
  let session = await requireSession(client, sessionId);
  assertSessionAccess(req, session);
  if (session.status === "COMPLETED" && session.asset) return ensureCompletedSessionPreview(req, session, client);
  if (["FAILED", "CANCELLED", "EXPIRED"].includes(session.status)) {
    throw new ApiError(409, `Upload session is ${session.status.toLowerCase()}`);
  }
  const currentTime = now();
  if (session.expiresAt <= currentTime && session.status !== "VALIDATING") {
    const cleanupDeadline = computeUploadSessionCleanupDeadline(session, UPLOAD_CAPABILITY_GRACE_MS);
    if (cleanupDeadline <= currentTime) {
      await client.assetUploadSession.updateMany({
        where: {
          id: session.id,
          updatedAt: session.updatedAt,
          status: { in: ["PENDING", "UPLOADING"] },
          cleanupHold: false,
          recoveryRequired: false,
        },
        data: {
          status: "EXPIRED",
          expiredAt: currentTime,
          lastErrorCode: "UPLOAD_SESSION_EXPIRED",
        },
      });
      throw new ApiError(409, "Upload session has expired");
    }
    throw new ApiError(409, "Upload session has expired and is awaiting capability drain");
  }

  const validationToken = randomUUID();
  const claimed = await client.assetUploadSession.updateMany({
    where: {
      id: session.id,
      OR: [
        { status: { in: ["PENDING", "UPLOADING"] } },
        {
          status: "VALIDATING",
          startedValidatingAt: { lte: new Date(currentTime.getTime() - VALIDATING_STALE_MS) },
          cleanupHold: false,
          recoveryRequired: false,
        },
      ],
    },
    data: {
      status: "VALIDATING",
      validationToken,
      startedValidatingAt: currentTime,
      lastErrorCode: null,
    },
  });
  if (claimed.count !== 1) throw new ApiError(409, "Upload session is already being completed");
  session = await requireSession(client, session.id);

  const stagingExists = await storage.exists(session.stagingKey);
  const inspectionKey = stagingExists ? session.stagingKey : session.finalKey;
  let inspection;
  try {
    inspection = await inspectAssetCandidate({
      kind: session.kind,
      metadata: { upload: { sessionId: session.id } },
    }, inspectionKey, storage);
  } catch (error) {
    if (error instanceof MissingStorageObjectError || error?.code === "STORAGE_OBJECT_MISSING") {
      await updateValidationClaim(client, session.id, validationToken, {
        status: "UPLOADING",
        validationToken: null,
        startedValidatingAt: null,
        lastErrorCode: "STAGING_OBJECT_NOT_UPLOADED",
      });
      throw new ApiError(409, "Upload bytes are not available yet");
    }
    await client.assetUploadSession.updateMany({
      where: { id: session.id, status: "VALIDATING", validationToken },
      data: { lastErrorCode: safeErrorCode(error, "UPLOAD_INSPECTION_FAILED") },
    }).catch(() => {});
    throw error;
  }
  if (inspection.errors.length > 0) {
    await updateValidationClaim(client, session.id, validationToken, {
      status: "FAILED",
      validationToken: null,
      lastErrorCode: inspection.errors[0]?.code ?? "UPLOAD_VALIDATION_FAILED",
    });
    throw new ApiError(422, "Uploaded object failed validation", {
      codes: inspection.errors.map((error) => error.code),
    });
  }

  await updateValidationClaim(client, session.id, validationToken, {
    startedValidatingAt: now(),
  }, { retainClaim: true });
  try {
    if (stagingExists) {
      try {
        await storage.promoteObject(session.stagingKey, session.finalKey, {
          sourceIdentity: objectIdentity(inspection),
          deleteSource: false,
        });
      } catch (error) {
        if (error?.code !== "STORAGE_OBJECT_ALREADY_EXISTS") throw error;
        const finalInspection = await inspectAssetCandidate({
          kind: session.kind,
          metadata: { upload: { sessionId: session.id } },
        }, session.finalKey, storage);
        if (finalInspection.errors.length > 0 || !samePromotedObject(inspection, finalInspection)) {
          throw error;
        }
        inspection = finalInspection;
      }
      const finalInspection = await inspectAssetCandidate({
        kind: session.kind,
        metadata: { upload: { sessionId: session.id } },
      }, session.finalKey, storage);
      if (finalInspection.errors.length > 0 || !samePromotedObject(inspection, finalInspection)) {
        const error = new Error("Promoted object identity does not match the validated staging object");
        error.code = "PROMOTED_OBJECT_IDENTITY_MISMATCH";
        throw error;
      }
      inspection = finalInspection;
    }
  } catch (error) {
    await client.assetUploadSession.updateMany({
      where: { id: session.id, status: "VALIDATING", validationToken },
      data: {
        cleanupHold: true,
        recoveryRequired: true,
        lastErrorCode: safeErrorCode(error, "UPLOAD_PROMOTION_FAILED"),
      },
    }).catch(() => {});
    throw error;
  }
  const completedAt = now();
  try {
    session = await client.$transaction(async (tx) => {
      const existing = await tx.assetUploadSession.findUnique({
        where: { id: session.id },
        include: { asset: { include: assetReferenceInclude } },
      });
      if (existing.asset) return existing;
      if (existing.status !== "VALIDATING" || existing.validationToken !== validationToken) {
        throw new ApiError(409, "Upload completion was superseded");
      }
      const asset = await tx.asset.create({
        data: {
          key: session.finalKey,
          kind: session.kind,
          status: "READY",
          mimeType: inspection.mimeType,
          sizeBytes: BigInt(inspection.sizeBytes),
          checksum: inspection.checksum ?? null,
          metadata: inspection.metadata,
          validationErrors: null,
          lastValidatedAt: completedAt,
          organizationId: session.organizationId,
          visibility: session.organizationId ? "ORGANIZATION" : "SYSTEM",
          createdByUserId: session.createdByUserId,
          ...(Array.isArray(session.tags) && session.tags.length > 0
            ? { tags: { createMany: { data: session.tags.map((tag) => ({ tag })), skipDuplicates: true } } }
            : {}),
        },
      });
      const linked = await tx.assetUploadSession.updateMany({
        where: { id: session.id, status: "VALIDATING", validationToken },
        data: {
          status: "COMPLETED",
          validationToken: null,
          assetId: asset.id,
          completedAt,
          lastErrorCode: null,
        },
      });
      if (linked.count !== 1) throw new ApiError(409, "Upload completion was superseded");
      return tx.assetUploadSession.findUniqueOrThrow({
        where: { id: session.id },
        include: { asset: { include: assetReferenceInclude } },
      });
    });
  } catch (error) {
    // The final object may already have been promoted. Keep VALIDATING so a
    // stale-claim retry can reconcile it instead of manufacturing another key.
    await client.assetUploadSession.updateMany({
      where: { id: session.id, status: "VALIDATING", validationToken },
      data: { lastErrorCode: safeErrorCode(error, "ASSET_CREATE_FAILED") },
    }).catch(() => {});
    throw error;
  }

  return ensureCompletedSessionPreview(req, session, client);
}

export async function cancelAssetUploadSession(req, sessionId, {
  client = prisma,
  now = () => new Date(),
} = {}) {
  let session = await requireSession(client, sessionId);
  assertSessionAccess(req, session);
  if (session.status === "COMPLETED") throw new ApiError(409, "Completed uploads cannot be cancelled");
  if (["VALIDATING", "EXPIRED"].includes(session.status)) throw new ApiError(409, `Upload session is ${session.status.toLowerCase()}`);

  if (session.status !== "CANCELLED") {
    const claim = await client.assetUploadSession.updateMany({
      where: { id: session.id, status: { in: ["PENDING", "UPLOADING", "FAILED"] } },
      data: { status: "CANCELLED", cancelledAt: now(), lastErrorCode: null },
    });
    if (claim.count !== 1) throw new ApiError(409, "Upload session cannot be cancelled");
  }
  session = await requireSession(client, session.id);
  return serializeSession(req, session, null);
}

async function requireSession(client, id) {
  const session = await client.assetUploadSession.findUnique({
    where: { id },
    include: { asset: { include: assetReferenceInclude } },
  });
  if (!session) throw new ApiError(404, "Upload session not found");
  return session;
}

function serializeSession(req, session, upload) {
  return {
    uploadId: session.id,
    status: session.status,
    expiresAt: session.expiresAt,
    capabilityExpiresAt: session.capabilityExpiresAt,
    asset: session.asset ? serializeAsset(req, session.asset) : null,
    upload,
  };
}

async function ensureCompletedSessionPreview(req, session, client) {
  if (session.asset && PREVIEWABLE_ASSET_KINDS.has(session.asset.kind)) {
    await enqueuePrimaryPreviewJob(session.asset, "upload-session-complete", client);
    session = await requireSession(client, session.id);
  }
  return serializeSession(req, session, null);
}

function assertSessionAccess(req, session) {
  if (!canAccessResource(req.actor, session, "write")) throw new ApiError(403, "Insufficient permissions");
}

function assertDirectUpload(storage) {
  if (!storage.capabilities?.directUpload) {
    throw new ApiError(409, `Direct upload is not supported by the ${storage.name} provider`);
  }
}

function samePromotedObject(source, destination) {
  if (source.sizeBytes !== destination.sizeBytes || source.mimeType !== destination.mimeType) return false;
  if (source.checksum && destination.checksum) return source.checksum === destination.checksum;
  return Boolean(source.etag && destination.etag && source.etag === destination.etag);
}

function objectIdentity(inspection) {
  return {
    etag: inspection.etag ?? null,
    checksum: inspection.checksum ?? null,
    sizeBytes: inspection.sizeBytes,
  };
}

function uploadScopeKey(actor) {
  if (actor?.organizationId) return `organization:${actor.organizationId}`;
  if (actor?.userId) return `user:${actor.userId}`;
  return "system:legacy-admin";
}

async function reserveUploadCapability(client, sessionId, issuedAt, expiresInSeconds) {
  const expiresAt = new Date(issuedAt.getTime() + expiresInSeconds * 1000);
  return client.$transaction(async (tx) => {
    const reserved = await tx.assetUploadSession.updateMany({
      where: {
        id: sessionId,
        status: { in: ["PENDING", "UPLOADING"] },
        expiresAt: { gt: issuedAt },
        cleanupHold: false,
        recoveryRequired: false,
      },
      data: {
        capabilityGeneration: { increment: 1 },
        status: "UPLOADING",
        lastErrorCode: null,
      },
    });
    if (reserved.count !== 1) return null;
    const current = await tx.assetUploadSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: { capabilityGeneration: true },
    });
    await tx.assetUploadSession.updateMany({
      where: {
        id: sessionId,
        OR: [
          { capabilityExpiresAt: null },
          { capabilityExpiresAt: { lt: expiresAt } },
        ],
      },
      data: { capabilityExpiresAt: expiresAt },
    });
    return tx.assetUploadCapability.create({
      data: {
        sessionId,
        generation: current.capabilityGeneration,
        expiresAt,
      },
    });
  });
}

async function markUploadCapabilityIssued(client, capability, signedAt, expiresInSeconds) {
  const conservativeExpiresAt = new Date(signedAt.getTime() + expiresInSeconds * 1000);
  await client.$transaction(async (tx) => {
    await tx.assetUploadCapability.update({
      where: { id: capability.id },
      data: {
        issuedAt: signedAt,
        expiresAt: conservativeExpiresAt,
        lastErrorCode: null,
      },
    });
    await tx.assetUploadSession.updateMany({
      where: {
        id: capability.sessionId,
        OR: [
          { capabilityExpiresAt: null },
          { capabilityExpiresAt: { lt: conservativeExpiresAt } },
        ],
      },
      data: { capabilityExpiresAt: conservativeExpiresAt },
    });
  });
}

async function updateValidationClaim(client, sessionId, validationToken, data, { retainClaim = false } = {}) {
  const result = await client.assetUploadSession.updateMany({
    where: { id: sessionId, status: "VALIDATING", validationToken },
    data: retainClaim ? data : { ...data, validationToken: data.validationToken ?? null },
  });
  if (result.count !== 1) throw new ApiError(409, "Upload completion was superseded");
}

function hashUploadRequest(input) {
  const stable = {
    key: input.key,
    kind: input.kind,
    filename: input.filename,
    declaredSizeBytes: input.declaredSizeBytes,
    declaredContentType: input.declaredContentType,
    name: input.name ?? null,
    description: input.description ?? null,
    tags: [...(input.tags ?? [])].sort(),
  };
  return createHash("sha256").update(JSON.stringify(stable)).digest("hex");
}

function safeErrorCode(error, fallback) {
  return typeof error?.code === "string" && /^[A-Z0-9_:-]{1,80}$/.test(error.code)
    ? error.code
    : fallback;
}

function uniquifyKey(key) {
  const lastSlash = key.lastIndexOf("/");
  const dir = lastSlash >= 0 ? key.slice(0, lastSlash + 1) : "";
  const filename = lastSlash >= 0 ? key.slice(lastSlash + 1) : key;
  const lastDot = filename.lastIndexOf(".");
  const stem = lastDot >= 0 ? filename.slice(0, lastDot) : filename;
  const ext = lastDot >= 0 ? filename.slice(lastDot) : "";
  return `${dir}${stem}-${randomUUID()}${ext}`;
}
