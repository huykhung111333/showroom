import { createHash, randomUUID } from "node:crypto";
import prisma from "./prisma.js";
import { ApiError } from "../middleware/errors.js";

/**
 * Stable hash of a draft config snapshot — key order never changes the
 * result, so an unrelated re-serialization of the same content doesn't
 * spuriously mark a submitted review stale.
 */
export function computeDraftHash(configSnapshot) {
  return createHash("sha256").update(stableStringify(configSnapshot)).digest("hex");
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * The single review a target is currently going through, if any. At most one
 * SUBMITTED review may be active per (targetType, targetId) — see
 * createReview.
 */
export function getActiveReview(targetType, targetId, client = prisma) {
  return client.publishReview.findFirst({
    where: { targetType, targetId, status: "SUBMITTED" },
  });
}

/** Full review history for a target, oldest first. Rows are never deleted. */
export function listReviewsForTarget(targetType, targetId, client = prisma) {
  return client.publishReview.findMany({
    where: { targetType, targetId },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * Submit a draft for review. Throws 409 if the target already has an active
 * (SUBMITTED) review — it must be resolved (approved/rejected/canceled) or
 * go stale before a new submission is accepted.
 */
export async function createReview(
  { targetType, targetId, organizationId, submittedByUserId, draftHash, draftVersion, checklistSnapshot, submitComment },
  client = prisma,
) {
  const active = await getActiveReview(targetType, targetId, client);
  if (active) {
    throw new ApiError(409, "This target already has a publish review in progress");
  }

  return client.publishReview.create({
    data: {
      id: randomUUID(),
      targetType,
      targetId,
      organizationId,
      submittedByUserId,
      status: "SUBMITTED",
      draftHash,
      draftVersion: draftVersion ?? null,
      checklistSnapshot,
      submitComment: submitComment ?? null,
    },
  });
}

/**
 * Mark the active review stale if the draft has changed since it was
 * submitted. No-op if there is no active review, or its hash still matches.
 */
export async function markStaleIfDraftChanged(targetType, targetId, newDraftHash, client = prisma) {
  const active = await getActiveReview(targetType, targetId, client);
  if (!active || active.draftHash === newDraftHash) return null;
  return client.publishReview.update({ where: { id: active.id }, data: { status: "STALE" } });
}
