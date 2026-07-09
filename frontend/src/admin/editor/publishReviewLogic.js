const ACTIVE_STATUSES = new Set(["SUBMITTED", "STALE"]);
const RESOLVED_STATUSES = new Set(["REJECTED", "CANCELED", "PUBLISHED"]);

/** Actor can publish this org's content directly, no review needed. */
export function canPublishDirect(permissions) {
  return Boolean(permissions?.includes("org.content.publish"));
}

/** Actor must submit for review instead of publishing directly. */
export function canSubmitForReview(permissions) {
  return Boolean(permissions?.includes("org.content.submit_publish"));
}

/** The review currently blocking a new submission (SUBMITTED or STALE), if any. */
export function findActiveReview(reviews) {
  return reviews?.find((review) => ACTIVE_STATUSES.has(review.status)) ?? null;
}

/**
 * The most recent resolved review (REJECTED/CANCELED/PUBLISHED). Reviews are
 * returned oldest-first by the API, so the last matching entry is the most
 * recent one — useful for showing "why was my last submission rejected"
 * once there is no active review blocking a resubmit.
 */
export function findLastResolvedReview(reviews) {
  if (!reviews?.length) return null;
  const resolved = reviews.filter((review) => RESOLVED_STATUSES.has(review.status));
  return resolved.length ? resolved[resolved.length - 1] : null;
}
